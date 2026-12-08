import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { App, ArnFormat, Duration, RemovalPolicy, SecretValue, Stack, CfnOutput } from 'aws-cdk-lib';
import * as apigw from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as cdn from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as auth from 'aws-cdk-lib/aws-cognito';
import * as dynamo from 'aws-cdk-lib/aws-dynamodb';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { SqsDestination } from 'aws-cdk-lib/aws-lambda-destinations';
import { DynamoEventSource, SqsDlq } from 'aws-cdk-lib/aws-lambda-event-sources';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as secrets from 'aws-cdk-lib/aws-secretsmanager';
import * as deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';

// Resolve package paths from dist/app.js so assets are independent of the shell directory.
const backendRoot = fileURLToPath(new URL('../../backend/', import.meta.url));
const frontendDist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
const app = new App();
const stack = new Stack(app, 'KellettAIGameMakerStudio', {
  description: 'KellettAI Game Maker Studio web app and isolated game build jobs',
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION },
});
const prefix = `gms-${createHash('sha256').update(stack.stackName).digest('hex').slice(0, 10)}`;
const workerRepository = app.node.tryGetContext('workerRepository');
const workerImage = app.node.tryGetContext('workerImage') ?? 'latest';
const workerArch = app.node.tryGetContext('workerArch') ?? 'X86_64';
const workerCpu = String(app.node.tryGetContext('workerCpu') ?? '1024');
const workerMemory = String(app.node.tryGetContext('workerMemory') ?? '2048');
const workerCommand = JSON.parse(app.node.tryGetContext('workerCommand') ?? '[]');
// Keep the app key outside the per-job secret prefix so ECS cannot read it.
const githubAppSecretName = app.node.tryGetContext('githubAppSecretName') ?? 'game-maker-studio/github-app';
if (typeof githubAppSecretName !== 'string' || !githubAppSecretName.trim() || githubAppSecretName.startsWith(`${prefix}/`)) {
  throw new Error('Set githubAppSecretName to a Secrets Manager name outside the build secret prefix.');
}
const githubAppSecret = secrets.Secret.fromSecretNameV2(stack, 'GitHubAppSecret', githubAppSecretName);
if (typeof workerRepository !== 'string' || !workerRepository.trim()) {
  throw new Error('Set -c workerRepository=<existing ECR repository name>.');
}
if (!Array.isArray(workerCommand) || workerCommand.some(value => typeof value !== 'string')) {
  throw new Error('workerCommand must be a JSON array of strings.');
}
if (!['X86_64', 'ARM64'].includes(workerArch)) throw new Error('workerArch must be X86_64 or ARM64.');

/** Creates an encrypted, private S3 bucket with transport enforcement. */
function privateBucket(id: string, options: s3.BucketProps = {}) {
  return new s3.Bucket(stack, id, {
    blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL, enforceSSL: true,
    encryption: s3.BucketEncryption.S3_MANAGED, ...options,
  });
}

/** Bundles a Lambda with the SDK versions pinned by the backend package. */
function nodeFunction(id: string, entry: 'api' | 'dispatch' | 'worker', environment: Record<string, string>, timeout = 30) {
  return new NodejsFunction(stack, id, {
    entry: `${backendRoot}${entry}.ts`, projectRoot: backendRoot,
    depsLockFilePath: `${backendRoot}package-lock.json`, handler: 'handler',
    runtime: lambda.Runtime.NODEJS_22_X, environment, timeout: Duration.seconds(timeout),
    memorySize: 256, bundling: { bundleAwsSDK: true },
  });
}

/** Builds an ARN pattern scoped to this stack's ephemeral ECS task definitions. */
function definitionArn() {
  return stack.formatArn({ service: 'ecs', resource: 'task-definition', resourceName: `${prefix}-*:*`, arnFormat: ArnFormat.SLASH_RESOURCE_NAME });
}

// The input prefix expires as a fallback if dispatch fails before workflow cleanup.
const jobBucket = privateBucket('Jobs', {
  removalPolicy: RemovalPolicy.RETAIN,
  lifecycleRules: [
    { prefix: 'inputs/', expiration: Duration.days(1) },
    { prefix: 'builds/', expiration: Duration.days(30) },
  ],
});
const siteBucket = privateBucket('Website');
const table = new dynamo.Table(stack, 'Workspace', {
  partitionKey: { name: 'pk', type: dynamo.AttributeType.STRING },
  sortKey: { name: 'sk', type: dynamo.AttributeType.STRING },
  billingMode: dynamo.BillingMode.PAY_PER_REQUEST,
  pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
  stream: dynamo.StreamViewType.NEW_IMAGE,
  removalPolicy: RemovalPolicy.RETAIN,
});
table.addGlobalSecondaryIndex({
  indexName: 'ByBuildOwner',
  partitionKey: { name: 'buildOwner', type: dynamo.AttributeType.STRING },
  sortKey: { name: 'buildOrder', type: dynamo.AttributeType.STRING },
});
const jobEnv = { TABLE_NAME: table.tableName, JOB_BUCKET: jobBucket.bucketName };

// Fargate requires outbound access to ECR, GitHub and the agent service. There are no inbound rules.
const vpc = new ec2.Vpc(stack, 'BuildNetwork', {
  maxAzs: 2, natGateways: 0, subnetConfiguration: [{ name: 'egress', subnetType: ec2.SubnetType.PUBLIC }],
  restrictDefaultSecurityGroup: true,
});
const cluster = new ecs.Cluster(stack, 'BuildCluster', { vpc });
const securityGroup = new ec2.SecurityGroup(stack, 'BuildTasks', { vpc, description: 'Outbound access for build workers' });
const workerLogs = new logs.LogGroup(stack, 'WorkerLogs', { retention: logs.RetentionDays.ONE_MONTH });
const repository = ecr.Repository.fromRepositoryName(stack, 'WorkerRepository', workerRepository);
const image = workerImage.startsWith('sha256:')
  ? repository.repositoryUriForDigest(workerImage)
  : repository.repositoryUriForTag(workerImage);
const executionRole = new iam.Role(stack, 'WorkerExecutionRole', { assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com') });
const secretArn = stack.formatArn({
  service: 'secretsmanager', resource: 'secret', resourceName: `${prefix}/*`, arnFormat: ArnFormat.COLON_RESOURCE_NAME,
});
repository.grantPull(executionRole);
workerLogs.grantWrite(executionRole);
executionRole.addToPolicy(new iam.PolicyStatement({ actions: ['secretsmanager:GetSecretValue'], resources: [secretArn] }));

const worker = nodeFunction('WorkerControl', 'worker', {
  ...jobEnv, WORKER_IMAGE: image, EXECUTION_ROLE: executionRole.roleArn, WORKER_LOG_GROUP: workerLogs.logGroupName,
  WORKER_PREFIX: prefix, WORKER_CPU: workerCpu, WORKER_MEMORY: workerMemory, WORKER_ARCH: workerArch,
  WORKER_COMMAND: JSON.stringify(workerCommand),
  GITHUB_APP_SECRET: githubAppSecretName,
});
githubAppSecret.grantRead(worker);
table.grant(worker, 'dynamodb:UpdateItem');
jobBucket.grantRead(worker, 'inputs/*');
jobBucket.grantDelete(worker, 'inputs/*');
jobBucket.grantRead(worker, 'builds/*');
jobBucket.grantPut(worker, 'builds/*');
worker.addToRolePolicy(new iam.PolicyStatement({
  actions: ['secretsmanager:CreateSecret', 'secretsmanager:DescribeSecret', 'secretsmanager:DeleteSecret'], resources: [secretArn],
}));
worker.addToRolePolicy(new iam.PolicyStatement({
  actions: ['ecs:RegisterTaskDefinition', 'ecs:DescribeTaskDefinition', 'ecs:DeregisterTaskDefinition'], resources: ['*'],
}));
worker.addToRolePolicy(new iam.PolicyStatement({ actions: ['ecs:DeleteTaskDefinitions'], resources: [definitionArn()] }));
const passRole = { actions: ['iam:PassRole'], resources: [executionRole.roleArn], conditions: { StringEquals: { 'iam:PassedToService': 'ecs-tasks.amazonaws.com' } } };
worker.addToRolePolicy(new iam.PolicyStatement(passRole));

// The state machine carries job identifiers and ECS metadata. ECS resolves credentials at startup.
const aws = `arn:${stack.partition}:states:::`;
const retries = [{ ErrorEquals: ['States.ALL'], IntervalSeconds: 2, BackoffRate: 2, MaxAttempts: 5 }];
const onFailure = [{ ErrorEquals: ['States.ALL'], ResultPath: '$.failure', Next: 'Finish' }];
const workflow = new sfn.StateMachine(stack, 'BuildWorkflow', {
  stateMachineType: sfn.StateMachineType.STANDARD,
  definitionBody: sfn.DefinitionBody.fromString(stack.toJsonString({
    Comment: 'Prepare temporary credentials, run the worker, verify the executable and clean up',
    StartAt: 'Prepare', TimeoutSeconds: 3900,
    States: {
      Prepare: {
        Type: 'Task', Resource: worker.functionArn, Parameters: { action: 'prepare', 'job.$': '$' },
        ResultPath: '$.prepared', Retry: retries, Catch: onFailure, Next: 'Build',
      },
      Build: {
        Type: 'Task', Resource: `${aws}ecs:runTask.sync`, TimeoutSeconds: 3600,
        Parameters: {
          Cluster: cluster.clusterArn, 'TaskDefinition.$': '$.prepared.taskDefinitionArn',
          LaunchType: 'FARGATE', PlatformVersion: '1.4.0',
          NetworkConfiguration: { AwsvpcConfiguration: {
            AssignPublicIp: 'ENABLED', Subnets: vpc.publicSubnets.map(subnet => subnet.subnetId),
            SecurityGroups: [securityGroup.securityGroupId],
          } },
        },
        ResultPath: '$.task', Catch: onFailure, Next: 'Finish',
      },
      Finish: {
        Type: 'Task', Resource: worker.functionArn, Parameters: { action: 'finish', 'job.$': '$' },
        Retry: retries, End: true,
      },
    },
  })),
});
worker.grantInvoke(workflow.role);
workflow.addToRolePolicy(new iam.PolicyStatement({
  actions: ['ecs:RunTask'], resources: [definitionArn()], conditions: { ArnEquals: { 'ecs:cluster': cluster.clusterArn } },
}));
workflow.addToRolePolicy(new iam.PolicyStatement({ actions: ['ecs:DescribeTasks', 'ecs:StopTask'], resources: ['*'] }));
workflow.addToRolePolicy(new iam.PolicyStatement(passRole));
workflow.addToRolePolicy(new iam.PolicyStatement({
  actions: ['events:PutTargets', 'events:PutRule', 'events:DescribeRule'],
  resources: [stack.formatArn({ service: 'events', resource: 'rule', resourceName: 'StepFunctionsGetEventsForECSTaskRule' })],
}));

// An external execution stop bypasses the workflow's Finish state.
const failures = new sqs.Queue(stack, 'WorkflowDeadLetters', { retentionPeriod: Duration.days(14), enforceSSL: true });
worker.configureAsyncInvoke({ onFailure: new SqsDestination(failures) });
new events.Rule(stack, 'InterruptedBuilds', {
  eventPattern: {
    source: ['aws.states'], detailType: ['Step Functions Execution Status Change'],
    detail: { stateMachineArn: [workflow.stateMachineArn], status: ['ABORTED', 'TIMED_OUT', 'FAILED'] },
  },
  targets: [new targets.LambdaFunction(worker, { deadLetterQueue: failures })],
});
const dispatch = nodeFunction('DispatchBuild', 'dispatch', { STATE_MACHINE: workflow.stateMachineArn });
workflow.grantStartExecution(dispatch);
dispatch.addEventSource(new DynamoEventSource(table, {
  startingPosition: lambda.StartingPosition.TRIM_HORIZON, batchSize: 1, retryAttempts: 50,
  onFailure: new SqsDlq(failures),
  // Stream filters match the DynamoDB image. A job can enter queued only when it is created.
  filters: [lambda.FilterCriteria.filter({ dynamodb: {
    Keys: { sk: { S: [{ prefix: 'JOB#' }] } }, NewImage: { status: { S: ['queued'] } },
  } })],
}));

const apiHandler = nodeFunction('WorkspaceApi', 'api', { ...jobEnv, GITHUB_APP_SECRET: githubAppSecretName });
githubAppSecret.grantRead(apiHandler);
table.grantReadWriteData(apiHandler);
jobBucket.grantPut(apiHandler, 'inputs/*');
jobBucket.grantRead(apiHandler, 'builds/*');
const pool = new auth.UserPool(stack, 'Customers', {
  // Preserve the pool's email sign-in alias while disabling native self-registration.
  selfSignUpEnabled: false, signInAliases: { email: true },
  autoVerify: { email: true }, accountRecovery: auth.AccountRecovery.EMAIL_ONLY,
  removalPolicy: RemovalPolicy.RETAIN,
});
const domain = pool.addDomain('LoginDomain', { cognitoDomain: { domainPrefix: `${prefix}-${stack.account}-${stack.region}` } });
// Seed a console-editable secret. Keep the real credentials if the stack is removed.
const googleOAuthSecretName = app.node.tryGetContext('googleOAuthSecretName') ?? 'game-maker-studio/google-oauth';
const googleOAuthSecret = new secrets.Secret(stack, 'GoogleOAuthSecret', {
  secretName: googleOAuthSecretName,
  description: 'Google OAuth credentials for the Game Maker Studio Cognito provider',
  removalPolicy: RemovalPolicy.RETAIN,
  secretObjectValue: {
    clientId: SecretValue.unsafePlainText('000000000000-placeholder.apps.googleusercontent.com'),
    clientSecret: SecretValue.unsafePlainText('replace-in-secrets-manager'),
  },
});
const googleScopes = ['openid', 'email', 'profile'];
// CloudFormation resolves the initial credentials when it creates the provider.
const google = new auth.UserPoolIdentityProviderGoogle(stack, 'GoogleIdentityProvider', {
  userPool: pool,
  clientId: googleOAuthSecret.secretValueFromJson('clientId').unsafeUnwrap(),
  clientSecretValue: googleOAuthSecret.secretValueFromJson('clientSecret'),
  scopes: googleScopes,
  attributeMapping: { email: auth.ProviderAttribute.GOOGLE_EMAIL },
});
// Resolve the current value on every update. One worker prevents old invocations from overwriting newer edits.
const syncGoogleOAuth = new lambda.Function(stack, 'SyncGoogleOAuth', {
  runtime: lambda.Runtime.NODEJS_22_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset(fileURLToPath(new URL('./google-oauth-sync/', import.meta.url))),
  timeout: Duration.seconds(30),
  reservedConcurrentExecutions: 1,
  environment: {
    GOOGLE_OAUTH_SECRET_ARN: googleOAuthSecret.secretArn,
    USER_POOL_ID: pool.userPoolId,
    GOOGLE_OAUTH_SCOPES: googleScopes.join(' '),
  },
});
googleOAuthSecret.grantRead(syncGoogleOAuth);
syncGoogleOAuth.addToRolePolicy(new iam.PolicyStatement({
  actions: ['cognito-idp:UpdateIdentityProvider'],
  resources: [pool.userPoolArn],
}));
// Secrets Manager publishes this event for console edits without a CloudTrail trail.
const googleOAuthChanges = new events.Rule(stack, 'GoogleOAuthChanges', {
  eventPattern: {
    source: ['aws.secretsmanager'],
    detailType: ['Secret Label Updated'],
    detail: { name: [googleOAuthSecretName], labelUpdated: ['AWSCURRENT'] },
  },
  targets: [new targets.LambdaFunction(syncGoogleOAuth)],
});
googleOAuthChanges.node.addDependency(google);
const api = new apigw.HttpApi(stack, 'Api');
// Configure throttling on the CloudFormation resource for the default HTTP API stage.
const defaultStage = api.defaultStage?.node.defaultChild;
if (!(defaultStage instanceof apigw.CfnStage)) throw new Error('The HTTP API default stage is missing.');
defaultStage.addPropertyOverride('DefaultRouteSettings', { ThrottlingBurstLimit: 40, ThrottlingRateLimit: 20 });
const distribution = new cdn.Distribution(stack, 'Distribution', {
  defaultRootObject: 'index.html',
  defaultBehavior: {
    origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
    viewerProtocolPolicy: cdn.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
    responseHeadersPolicy: cdn.ResponseHeadersPolicy.SECURITY_HEADERS,
    cachePolicy: cdn.CachePolicy.CACHING_DISABLED,
  },
  additionalBehaviors: {
    '/api/*': {
      origin: new origins.HttpOrigin(`${api.httpApiId}.execute-api.${stack.region}.${stack.urlSuffix}`, { protocolPolicy: cdn.OriginProtocolPolicy.HTTPS_ONLY }),
      viewerProtocolPolicy: cdn.ViewerProtocolPolicy.HTTPS_ONLY,
      allowedMethods: cdn.AllowedMethods.ALLOW_ALL, cachePolicy: cdn.CachePolicy.CACHING_DISABLED,
      originRequestPolicy: cdn.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
    },
  },
});
const site = `https://${distribution.distributionDomainName}/`;
// Register the Vite origin only on stacks explicitly configured for local development.
const browserUrls = [site];
if (String(app.node.tryGetContext('allowLocalFrontend')) === 'true') browserUrls.push('http://localhost:5173/');
// Give Google sessions a new audience so tokens issued to the legacy client cannot access the API.
const client = pool.addClient('GoogleBrowser', {
  preventUserExistenceErrors: true,
  // Explicitly disable primary SDK sign-in flows. CDK still enables refresh token auth.
  authFlows: { userSrp: false },
  oAuth: {
    flows: { authorizationCodeGrant: true }, scopes: [auth.OAuthScope.OPENID, auth.OAuthScope.EMAIL],
    callbackUrls: browserUrls, logoutUrls: browserUrls,
  },
  supportedIdentityProviders: [auth.UserPoolClientIdentityProvider.GOOGLE],
});
// Cognito must register the Google provider before the client can reference it.
client.node.addDependency(google);
const issuer = `https://cognito-idp.${stack.region}.${stack.urlSuffix}/${pool.userPoolId}`;
const authorizer = new HttpJwtAuthorizer('CustomerJwt', issuer, { jwtAudience: [client.userPoolClientId] });
api.addRoutes({
  path: '/api/{proxy+}', methods: [apigw.HttpMethod.ANY], authorizer, authorizationScopes: ['openid'],
  integration: new HttpLambdaIntegration('Workspace', apiHandler),
});
new deploy.BucketDeployment(stack, 'PublishSite', {
  sources: [
    // The infrastructure synth and deploy scripts build this frontend asset before CDK runs.
    deploy.Source.asset(frontendDist),
    deploy.Source.jsonData('config.json', { issuer, clientId: client.userPoolClientId, loginDomain: domain.baseUrl() }),
  ],
  destinationBucket: siteBucket, distribution, distributionPaths: ['/*'],
});
new CfnOutput(stack, 'WebsiteUrl', { value: site });
new CfnOutput(stack, 'GoogleOAuthRedirectUri', { value: `${domain.baseUrl()}/oauth2/idpresponse` });
new CfnOutput(stack, 'UserPoolId', { value: pool.userPoolId });
new CfnOutput(stack, 'WorkerLogGroup', { value: workerLogs.logGroupName });
new CfnOutput(stack, 'BuildWorkflowArn', { value: workflow.stateMachineArn });
new CfnOutput(stack, 'WorkflowDeadLetterQueue', { value: failures.queueUrl });
