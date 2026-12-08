import {
  DeleteTaskDefinitionsCommand, DeregisterTaskDefinitionCommand, DescribeTaskDefinitionCommand,
  ECSClient, RegisterTaskDefinitionCommand,
} from '@aws-sdk/client-ecs';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { CreateSecretCommand, DeleteSecretCommand, DescribeSecretCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { jobPaths, setJobStatus } from './data.ts';
import { githubPushToken } from './github.ts';

import type { RuntimePlatform } from '@aws-sdk/client-ecs';
import type { RecordKey } from './types.ts';

interface Job extends RecordKey {
  id: string;
}

interface FinishedJob extends Job {
  task?: { Containers?: { Name?: string; ExitCode?: number }[] };
  prepared?: { taskDefinitionArn?: string };
  failure?: { Error?: string };
}

type WorkerEvent =
  | { source: 'aws.states'; detail: { input: string; output?: string } }
  | { source?: undefined; action: 'prepare'; job: Job }
  | { source?: undefined; action: 'finish'; job: FinishedJob };

const ecs = new ECSClient({});
const s3 = new S3Client({ requestChecksumCalculation: 'WHEN_REQUIRED' });
const secrets = new SecretsManagerClient({});
const bucket = process.env.JOB_BUCKET;

/** Names the temporary resources deterministically so retries can find and remove them. */
function names(id: string) {
  return { secret: `${process.env.WORKER_PREFIX}/${id}`, family: `${process.env.WORKER_PREFIX}-${id}` };
}

/** Treats a missing task definition as a normal condition during setup or cleanup. */
async function describeTask(taskDefinition: string) {
  try {
    const result = await ecs.send(new DescribeTaskDefinitionCommand({ taskDefinition }));
    return result.taskDefinition;
  } catch (error) {
    if (error instanceof Error && error.name === 'ClientException' && /unable to describe|not found/i.test(error.message)) return;
    throw error;
  }
}

/** Creates an isolated ECS definition with Secrets Manager references and no task role. */
async function prepare({ id, pk, sk }: Job) {
  const { secret, family } = names(id);
  const previous = await describeTask(family);
  if (previous) return { taskDefinitionArn: previous.taskDefinitionArn };

  const paths = jobPaths(id);
  const { Body } = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: paths.input }));
  if (!Body) throw new Error('The private build input is missing.');
  const { githubRepositoryId, githubToken: previousToken, ...input } = JSON.parse(await Body.transformToString());
  // Mint close to launch and keep pre-deployment jobs working from their original private inputs.
  const githubToken = githubRepositoryId ? await githubPushToken(githubRepositoryId) : previousToken;
  const upload = new PutObjectCommand({ Bucket: bucket, Key: paths.artifact, IfNoneMatch: '*' });
  const uploadUrl = await getSignedUrl(s3, upload, { expiresIn: 5400 });
  let secretArn;
  try {
    const { ARN } = await secrets.send(new CreateSecretCommand({
      Name: secret, SecretString: JSON.stringify({ ...input, githubToken, uploadUrl }),
    }));
    secretArn = ARN;
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'ResourceExistsException') throw error;
    const { ARN } = await secrets.send(new DescribeSecretCommand({ SecretId: secret }));
    secretArn = ARN;
  }
  await setJobStatus({ pk, sk }, 'running');

  // The execution role injects these values before launch. Code inside the worker receives no AWS credentials.
  const bindings = {
    PROMPT: 'prompt', GITHUB_REPO: 'repository', AGENT_TOKEN: 'agentToken',
    GITHUB_TOKEN: 'githubToken', ARTIFACT_UPLOAD_URL: 'uploadUrl',
  };
  const command: string[] = JSON.parse(process.env.WORKER_COMMAND ?? '');
  const task = await ecs.send(new RegisterTaskDefinitionCommand({
    family, executionRoleArn: process.env.EXECUTION_ROLE,
    networkMode: 'awsvpc', requiresCompatibilities: ['FARGATE'],
    cpu: process.env.WORKER_CPU, memory: process.env.WORKER_MEMORY,
    runtimePlatform: { operatingSystemFamily: 'LINUX', cpuArchitecture: process.env.WORKER_ARCH as RuntimePlatform['cpuArchitecture'] },
    containerDefinitions: [{
      name: 'worker', image: process.env.WORKER_IMAGE, essential: true,
      ...(command.length > 0 && { command }),
      environment: [{ name: 'JOB_ID', value: id }],
      secrets: Object.entries(bindings).map(([name, key]) => ({ name, valueFrom: `${secretArn}:${key}::` })),
      logConfiguration: { logDriver: 'awslogs', options: {
        'awslogs-group': process.env.WORKER_LOG_GROUP ?? '', 'awslogs-region': process.env.AWS_REGION ?? '',
        'awslogs-stream-prefix': 'agent',
      } },
    }],
  }));
  return { taskDefinitionArn: task.taskDefinition?.taskDefinitionArn };
}

/** Confirms S3 has an uploaded Windows binary before enabling a download. */
async function hasExecutable(id: string) {
  try {
    const { Body } = await s3.send(new GetObjectCommand({
      Bucket: bucket, Key: jobPaths(id).artifact, Range: 'bytes=0-1',
    }));
    if (!Body) return false;
    const bytes = await Body.transformToByteArray();
    return bytes[0] === 0x4d && bytes[1] === 0x5a;
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } } | null)?.$metadata?.httpStatusCode;
    if (status !== undefined && [403, 404, 416].includes(status)) return false;
    throw error;
  }
}

/** Discards credential-bearing input and temporary ECS resources when an execution ends. */
async function cleanup(id: string, taskDefinitionArn?: string) {
  const { secret, family } = names(id);
  const results = await Promise.allSettled([
    s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: jobPaths(id).input })),
    secrets.send(new DeleteSecretCommand({ SecretId: secret, ForceDeleteWithoutRecovery: true })).catch(error => {
      if (!(error instanceof Error) || error.name !== 'ResourceNotFoundException') throw error;
    }),
    removeTaskDefinition(taskDefinitionArn ?? family),
  ]);
  const failure = results.find(result => result.status === 'rejected');
  if (failure) throw failure.reason;
}

/** Deregisters and deletes a job-specific definition, including partially completed setup. */
async function removeTaskDefinition(reference: string) {
  const task = await describeTask(reference);
  if (!task?.taskDefinitionArn || task.status === 'DELETE_IN_PROGRESS') return;
  if (task.status === 'ACTIVE') {
    await ecs.send(new DeregisterTaskDefinitionCommand({ taskDefinition: task.taskDefinitionArn }));
  }
  const result = await ecs.send(new DeleteTaskDefinitionsCommand({ taskDefinitions: [task.taskDefinitionArn] }));
  if (result.failures?.length) throw new Error('ECS could not delete the job task definition.');
}

/** Updates customer-facing state using fixed messages that cannot leak container output. */
async function finish({ id, pk, sk, task, prepared, failure }: FinishedJob) {
  let status: 'failed' | 'succeeded' = 'failed';
  let message = 'The agent exited before completing the build.';
  if (failure?.Error === 'States.Timeout') message = 'The build exceeded its one-hour time limit.';
  if (failure?.Error === 'ExecutionInterrupted') message = 'The build workflow was interrupted.';
  if (!failure && task?.Containers?.find(container => container.Name === 'worker')?.ExitCode === 0) {
    if (await hasExecutable(id)) {
      status = 'succeeded';
      message = 'Windows executable is ready to download.';
    } else {
      message = 'The agent completed without uploading a Windows executable.';
    }
  }
  await setJobStatus({ pk, sk }, status, message);
  await cleanup(id, prepared?.taskDefinitionArn);
}

/** Runs a workflow step or cleans up an interrupted execution from EventBridge. */
export async function handler(event: WorkerEvent) {
  if (event.source === 'aws.states') {
    const detail = event.detail;
    const job = JSON.parse(detail.input);
    const output = detail.output ? JSON.parse(detail.output) : {};
    return finish({ ...job, prepared: output.prepared, failure: { Error: 'ExecutionInterrupted' } });
  }
  return event.action === 'prepare' ? prepare(event.job) : finish(event.job);
}
