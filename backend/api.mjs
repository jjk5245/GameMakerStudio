import { createHash } from 'node:crypto';
import { PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { db, jobPaths, list, read, table } from './data.mjs';
import { createGitHubRepository } from './github.mjs';
import { createHandler, field, RequestError, uuid } from './routes.mjs';

const s3 = new S3Client({});
const bucket = process.env.JOB_BUCKET;
/** Inserts a record only if its key is unused. */
async function put(item) {
  await db.send(new PutCommand({ TableName: table, Item: item, ConditionExpression: 'attribute_not_exists(pk)' }));
}

/** Updates approved properties in place so concurrent edits to other fields survive. */
async function update(key, values) {
  const entries = Object.entries({ ...values, updatedAt: new Date().toISOString() });
  try {
    const { Attributes } = await db.send(new UpdateCommand({
      TableName: table, Key: key, ConditionExpression: 'attribute_exists(pk)', ReturnValues: 'ALL_NEW',
      UpdateExpression: `SET ${entries.map((_, i) => `#f${i} = :v${i}`).join(', ')}`,
      ExpressionAttributeNames: Object.fromEntries(entries.map(([name], i) => [`#f${i}`, name])),
      ExpressionAttributeValues: Object.fromEntries(entries.map(([, value], i) => [`:v${i}`, value])),
    }));
    return Attributes;
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') return undefined;
    throw error;
  }
}

/** Stages a credential-bearing input privately, then queues a build via a DynamoDB stream. */
async function queueJob(body, owner, pk, project, ticket) {
  const requestId = field(body, 'requestId', 36);
  if (!uuid.test(requestId)) throw new RequestError(400, 'requestId must be a UUID.');
  const id = createHash('sha256').update(JSON.stringify([pk, ticket.id, requestId])).digest('hex').slice(0, 40);
  const key = { pk, sk: `JOB#${ticket.id}#${id}` };
  const existing = await read(key);
  if (existing) return existing;

  // Only projects provisioned by this backend have a verified repository ID for token scoping.
  if (!Number.isSafeInteger(project.githubRepositoryId) || project.githubRepositoryId < 1) {
    throw new RequestError(409, 'This project needs managed GitHub access. Contact your workspace administrator.');
  }
  const input = {
    prompt: field(body, 'prompt', 12000, true, true),
    agentToken: field(body, 'agentToken', 2048),
    repository: project.repository,
    githubRepositoryId: project.githubRepositoryId,
  };
  const snapshot = JSON.stringify(input);
  // Leave space for the signed upload URL under Secrets Manager's 64 KiB limit.
  if (Buffer.byteLength(snapshot) > 56 * 1024) throw new RequestError(400, 'The job input is too large.');
  // The first submission owns the snapshot, even if the same request reaches two Lambda invocations.
  try {
    await s3.send(new PutObjectCommand({
      Bucket: bucket, Key: jobPaths(id).input, Body: snapshot,
      ContentType: 'application/json', IfNoneMatch: '*',
    }));
  } catch (error) {
    if (error.$metadata?.httpStatusCode === 409) throw new RequestError(503, 'The job is being queued. Try again.');
    if (error.$metadata?.httpStatusCode !== 412) throw error;
  }
  const createdAt = new Date().toISOString();
  const item = {
    ...key, id, projectId: project.id, projectName: project.name, ticketId: ticket.id, ticketTitle: ticket.title,
    status: 'queued', createdAt, updatedAt: createdAt, buildOwner: owner, buildOrder: `${createdAt}#${id}`,
  };
  try {
    await put(item);
    return item;
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') return read(key);
    throw error;
  }
}

/** Returns up to fifty recent builds belonging to the signed-in user. */
async function recentBuilds(owner) {
  const { Items } = await db.send(new QueryCommand({
    TableName: table, IndexName: 'ByBuildOwner', Limit: 50, ScanIndexForward: false,
    KeyConditionExpression: 'buildOwner = :owner', ExpressionAttributeValues: { ':owner': owner },
  }));
  return Items;
}

/** Signs a short-lived download for a build that passed artifact verification. */
async function download(id) {
    const command = new GetObjectCommand({
      Bucket: bucket, Key: jobPaths(id).artifact, ResponseContentDisposition: 'attachment; filename="game.exe"',
    });
    return getSignedUrl(s3, command, { expiresIn: 300 });
}

// API Gateway supplies the verified Cognito identity to the shared routes.
export const handler = createHandler({ read, list, put, update, queueJob, recentBuilds, download }, createGitHubRepository);
