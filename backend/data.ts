import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

import type { QueryCommandInput } from '@aws-sdk/lib-dynamodb';
import type { RecordKey, WorkspaceRecord } from './types.ts';

export const db = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});
export const table = process.env.TABLE_NAME;

/** Reads the latest record so an immediate retry sees an earlier write. */
export async function read(key: RecordKey) {
  const { Item } = await db.send(new GetCommand({ TableName: table, Key: key, ConsistentRead: true }));
  return Item as WorkspaceRecord | undefined;
}

/** Reads every page of a project's features, tickets, or build records. */
export async function list(pk: string, prefix: string) {
  const items: WorkspaceRecord[] = [];
  let start: QueryCommandInput['ExclusiveStartKey'];
  do {
    const page = await db.send(new QueryCommand({
      TableName: table, ConsistentRead: true, ExclusiveStartKey: start,
      KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
      ExpressionAttributeValues: { ':pk': pk, ':prefix': prefix },
    }));
    items.push(...(page.Items ?? []) as WorkspaceRecord[]);
    start = page.LastEvaluatedKey;
  } while (start);
  return items;
}

/** Stores a build state without allowing workflow retries to reopen a finished build. */
export async function setJobStatus(key: RecordKey, status: 'running' | 'failed' | 'succeeded', message = '') {
  try {
    await db.send(new UpdateCommand({
      TableName: table, Key: key,
      UpdateExpression: 'SET #status = :status, #message = :message, updatedAt = :now',
      ConditionExpression: 'attribute_exists(pk) AND (#status = :queued OR #status = :running)',
      ExpressionAttributeNames: { '#status': 'status', '#message': 'message' },
      ExpressionAttributeValues: {
        ':status': status, ':message': message, ':now': new Date().toISOString(),
        ':queued': 'queued', ':running': 'running',
      },
    }));
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'ConditionalCheckFailedException') throw error;
  }
}

/** Keeps the private input and downloadable output in separate S3 prefixes. */
export function jobPaths(id: string) {
  return { input: `inputs/${id}.json`, artifact: `builds/${id}/game.exe` };
}
