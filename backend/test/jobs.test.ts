import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import type { RequestBody } from '../types.ts';
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { DescribeTaskDefinitionCommand, ECSClient, RegisterTaskDefinitionCommand } from '@aws-sdk/client-ecs';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { CreateSecretCommand, DeleteSecretCommand, GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';

process.env.TABLE_NAME = 'workspace';
process.env.JOB_BUCKET = 'job-bucket';
process.env.STATE_MACHINE = 'state-machine';
process.env.WORKER_PREFIX = 'gms';
process.env.WORKER_COMMAND = '[]';
process.env.GITHUB_APP_SECRET = 'workspace/github-app';
process.env.AWS_REGION = 'us-east-1';
process.env.AWS_ACCESS_KEY_ID = 'mock-key';
process.env.AWS_SECRET_ACCESS_KEY = 'mock-secret';

// Import the handlers after setting the environment their modules read on load.
const { handler: api } = await import('../api.ts');
const { handler: dispatch } = await import('../dispatch.ts');
const { handler: worker } = await import('../worker.ts');

const projectId = '00000000-0000-4000-8000-000000000001';
const ticketId = '00000000-0000-4000-8000-000000000002';
const requestId = '00000000-0000-4000-8000-000000000003';
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const appSecret = JSON.stringify({ appId: '1234', installationId: '5678', organization: 'studio', privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }) });

/** Supplies fake GitHub App configuration through the deployed secret lookup. */
function mockGitHubApp(t: TestContext) {
  return t.mock.method(SecretsManagerClient.prototype, 'send', async (command: GetSecretValueCommand) => {
    assert.equal(command.input.SecretId, 'workspace/github-app');
    return { SecretString: appSecret };
  });
}

/** Creates an HTTP API v2 event with a verified customer identity. */
function request(owner: string, method: string, path: string, body?: RequestBody) {
  return {
    rawPath: `/api${path}`, body: JSON.stringify(body),
    requestContext: { http: { method }, authorizer: { jwt: { claims: { sub: owner } } } },
  };
}

/** Verifies a project saves GitHub's URL and returns the same project on a repeated submission. */
test('project creation provisions a private GitHub repository and stores no token', async t => {
  mockGitHubApp(t);
  let saved: Record<string, unknown> | undefined;
  t.mock.method(DynamoDBDocumentClient.prototype, 'send', async (command: GetCommand | PutCommand) => {
    if (command instanceof PutCommand) {
      saved = command.input.Item;
      return {};
    }
    assert.deepEqual(command.input.Key, { pk: 'USER#alice', sk: `PROJECT#${requestId}` });
    return { Item: saved };
  });
  const github = t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    if (String(url).endsWith('/access_tokens')) {
      assert.equal(url, 'https://api.github.com/app/installations/5678/access_tokens');
      assert.match(new Headers(options?.headers).get('Authorization') ?? '', /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
      assert.deepEqual(JSON.parse(String(options?.body)), { permissions: { administration: 'write' } });
      return Response.json({ token: 'github-create-token' }, { status: 201 });
    }
    assert.equal(url, 'https://api.github.com/orgs/studio/repos');
    assert.equal(options?.method, 'POST');
    assert.equal(new Headers(options?.headers).get('Authorization'), 'Bearer github-create-token');
    const { name, ...settings } = JSON.parse(String(options?.body));
    assert.match(name, /^space-game-[0-9a-f]{24}$/);
    assert.deepEqual(settings, { private: true, auto_init: true });
    return Response.json({ id: 42, html_url: `https://github.com/studio/${name}`, private: true }, { status: 201 });
  });
  const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jzZkAAAAASUVORK5CYII=';
  const first = await api(request('alice', 'POST', '/projects', {
    requestId, name: 'Space Game', description: 'Fly a ship', logo,
  }));
  const retry = await api(request('alice', 'POST', '/projects', { requestId }));
  assert.equal(first.statusCode, 201);
  assert.deepEqual(retry, first);
  const result = JSON.parse(first.body);
  assert.match(result.repository, /^https:\/\/github\.com\/studio\/space-game-/);
  assert.equal(result.logo, logo);
  assert.equal(saved?.githubRepositoryId, 42);
  assert.equal('githubRepositoryId' in result, false);
  assert.equal(github.mock.callCount(), 2);
  assert.doesNotMatch(JSON.stringify([saved, first]), /github-create-token|githubToken/);
});

/** Simulates GitHub succeeding before the workspace could confirm the project write. */
test('project creation recovers the repository after an interrupted save', async t => {
  mockGitHubApp(t);
  let repoUrl = '';
  let writes = 0;
  t.mock.method(console, 'error', () => {});
  t.mock.method(DynamoDBDocumentClient.prototype, 'send', async (command: GetCommand | PutCommand) => {
    if (!(command instanceof PutCommand)) return {};
    if (++writes === 1) throw new Error('Storage unavailable');
    assert.equal(command.input.Item?.repository, repoUrl);
    return {};
  });
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    if (String(url).endsWith('/access_tokens')) return Response.json({ token: 'admin-token' });
    if (options?.method === 'POST') {
      const repository = `https://github.com/studio/${JSON.parse(String(options?.body)).name}`;
      if (repoUrl) {
        assert.equal(repository, repoUrl);
        return Response.json({}, { status: 422 });
      }
      repoUrl = repository;
      return Response.json({ id: 42, html_url: repoUrl, private: true }, { status: 201 });
    }
    assert.equal(url, repoUrl.replace('github.com/', 'api.github.com/repos/'));
    return Response.json({ id: 42, html_url: repoUrl, private: true });
  });
  const event = request('alice', 'POST', '/projects', { requestId, name: 'Space Game' });
  assert.equal((await api(event)).statusCode, 500);
  assert.equal((await api(event)).statusCode, 201);
  assert.equal(writes, 2);
});

/** Ensures a guessed project and ticket ID cannot cross owner partitions. */
test('build lookup stops at the authenticated owner’s project partition', async t => {
  const reads = t.mock.method(DynamoDBDocumentClient.prototype, 'send', async (command: GetCommand) => {
    assert.deepEqual(command.input.Key, { pk: 'USER#intruder', sk: `PROJECT#${projectId}` });
    return {};
  });
  const response = await api(request('intruder', 'GET', `/projects/${projectId}/tickets/${ticketId}/jobs/${'a'.repeat(40)}/download`));
  assert.equal(response.statusCode, 404);
  assert.equal(reads.mock.callCount(), 1);
});

/** Checks that resubmitting a job ID preserves the original input and leaves tokens out of DynamoDB. */
test('job submission uses an immutable private snapshot and returns the original build on retry', async t => {
  let saved: Record<string, unknown> | undefined;
  t.mock.method(DynamoDBDocumentClient.prototype, 'send', async (command: GetCommand | PutCommand) => {
    if (command instanceof PutCommand) {
      saved = command.input.Item;
      return {};
    }
    const sk = String(command.input.Key?.sk);
    if (sk.startsWith('PROJECT#')) return { Item: { id: projectId, name: 'Project', repository: 'https://github.com/example/game', githubRepositoryId: 42 } };
    if (sk.startsWith('TICKET#')) return { Item: { id: ticketId, title: 'Ticket' } };
    return { Item: saved };
  });
  const uploads = t.mock.method(S3Client.prototype, 'send', async (command: PutObjectCommand) => {
    const input = JSON.parse(String(command.input.Body));
    assert.equal(input.prompt, '  First line\nSecond line\n');
    assert.equal(input.agentToken, 'agent-private-value');
    assert.equal('githubToken' in input, false);
    assert.equal(input.githubRepositoryId, 42);
    assert.equal(command.input.IfNoneMatch, '*');
    assert.match(command.input.Key ?? '', /^inputs\/[0-9a-f]{40}\.json$/);
    return {};
  });
  const path = `/projects/${projectId}/tickets/${ticketId}/jobs`;
  const first = await api(request('alice', 'POST', path, {
    requestId, prompt: '  First line\nSecond line\n', agentToken: 'agent-private-value',
  }));
  const retry = await api(request('alice', 'POST', path, { requestId, prompt: 'changed' }));
  assert.equal(first.statusCode, 202);
  assert.deepEqual(retry, first);
  assert.equal(uploads.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(saved), /private-value|First line/);
});

/** Verifies the worker receives a write credential scoped to the project's verified repository. */
test('worker preparation mints a repository-scoped push token', async t => {
  // The worker reads the app secret, then writes only the installation token into the job secret.
  t.mock.method(SecretsManagerClient.prototype, 'send', async (command: GetSecretValueCommand | CreateSecretCommand) => {
    if (command instanceof GetSecretValueCommand) {
      assert.equal(command.input.SecretId, 'workspace/github-app');
      return { SecretString: appSecret };
    }
    const job = JSON.parse(command.input.SecretString ?? '');
    assert.equal(job.githubToken, 'repository-push-token');
    assert.equal('githubRepositoryId' in job, false);
    assert.equal('privateKey' in job, false);
    return { ARN: 'job-secret' };
  });
  t.mock.method(S3Client.prototype, 'send', async () => ({
    Body: { transformToString: async () => JSON.stringify({ repository: 'https://github.com/studio/game', githubRepositoryId: 42 }) },
  }));
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    assert.equal(url, 'https://api.github.com/app/installations/5678/access_tokens');
    assert.deepEqual(JSON.parse(String(options?.body)), { repository_ids: [42], permissions: { contents: 'write' } });
    return Response.json({ token: 'repository-push-token' });
  });
  t.mock.method(DynamoDBDocumentClient.prototype, 'send', async () => ({}));
  t.mock.method(ECSClient.prototype, 'send', async (command: DescribeTaskDefinitionCommand | RegisterTaskDefinitionCommand) => {
    if (command instanceof DescribeTaskDefinitionCommand) return {};
    assert.ok(command.input.containerDefinitions?.[0]?.secrets?.some(binding => binding.name === 'GITHUB_TOKEN'));
    return { taskDefinition: { taskDefinitionArn: 'task-definition' } };
  });
  assert.deepEqual(await worker({ action: 'prepare', job: { id: 'job-id', pk: 'pk', sk: 'sk' } }),
    { taskDefinitionArn: 'task-definition' });
});

/** Verifies stream redelivery can start only the named workflow for that build. */
test('dispatch is idempotent and sends only job identifiers to Step Functions', async t => {
  const starts = t.mock.method(SFNClient.prototype, 'send', async (command: StartExecutionCommand) => {
    assert.equal(command.input.name, 'job-id');
    assert.deepEqual(JSON.parse(command.input.input ?? ''), { pk: 'pk', sk: 'sk', id: 'job-id' });
    throw Object.assign(new Error(), { name: 'ExecutionAlreadyExists' });
  });
  await dispatch({ Records: [{ dynamodb: { NewImage: { pk: { S: 'pk' }, sk: { S: 'sk' }, id: { S: 'job-id' } } } }] });
  assert.equal(starts.mock.callCount(), 1);
});

/** Requires a valid artifact even when the worker reports a successful exit. */
test('worker leaves a missing executable unavailable and deletes staged credentials', async t => {
  let status;
  let removed = false;
  t.mock.method(DynamoDBDocumentClient.prototype, 'send', async (command: UpdateCommand) => {
    status = command.input.ExpressionAttributeValues?.[':status'];
    return {};
  });
  t.mock.method(S3Client.prototype, 'send', async (command: GetObjectCommand | DeleteObjectCommand) => {
    if (command instanceof GetObjectCommand) {
      assert.equal(command.input.Range, 'bytes=0-1');
      throw Object.assign(new Error(), { $metadata: { httpStatusCode: 404 } });
    }
    assert.equal(command.input.Key, 'inputs/build-id.json');
    removed = true;
    return {};
  });
  t.mock.method(ECSClient.prototype, 'send', async () => {
    throw Object.assign(new Error('Unable to describe task definition'), { name: 'ClientException' });
  });
  const deletes = t.mock.method(SecretsManagerClient.prototype, 'send', async (command: DeleteSecretCommand) => {
    assert.equal(command.input.SecretId, 'gms/build-id');
    return {};
  });
  await worker({ action: 'finish', job: {
    pk: 'pk', sk: 'sk', id: 'build-id', task: { Containers: [{ Name: 'worker', ExitCode: 0 }] },
  } });
  assert.equal(status, 'failed');
  assert.equal(removed, true);
  assert.equal(deletes.mock.callCount(), 1);
});
