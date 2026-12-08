# Game Maker Studio infrastructure

This package defines the AWS CDK stack. Run the commands below from `infra/` with Node.js 22.12+ in the 22.x series, or Node.js 24+. See the [worker image setup](../backend/README.md#connect-the-existing-worker-image) for the container requirements.

## Configure GitHub

Create a GitHub App and install it in the organization that will own the game repositories. Give it **Administration: Read and write** and **Contents: Read and write** repository permissions. Choose **All repositories** so the installation covers newly created repositories. Generate an App private key and note the App ID, installation ID, and organization login. [GitHub App installation tokens](https://docs.github.com/en/rest/apps/apps#create-an-installation-access-token-for-an-app)

In the stack's AWS account and region, save the following JSON as the secret value in AWS Secrets Manager under `game-maker-studio/github-app`. Set `privateKey` to the full PEM, escaping newlines in the JSON string. To use a different secret name, pass `-c githubAppSecretName=your-secret-name` to CDK.

```json
{
  "appId": "123456",
  "installationId": "987654",
  "organization": "your-github-org",
  "privateKey": "-----BEGIN RSA PRIVATE KEY-----\n...\n-----END RSA PRIVATE KEY-----\n"
}
```

Projects previously linked to individual GitHub accounts can still be opened. To enable managed builds for a legacy project, move its repository under the configured installation and have a workspace administrator verify the ownership mapping and backfill the project's `repository` URL and numeric `githubRepositoryId` in DynamoDB.

## Configure Google sign-in

Create a Web application OAuth client in Google Auth Platform and configure its audience for the Google accounts that should have workspace access. Cognito provisions a federated account the first time an eligible Google user signs in. [Configure Google as a Cognito identity provider](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-social-idp-google.html)

Register the Cognito login domain as an authorized JavaScript origin and its `/oauth2/idpresponse` endpoint as an authorized redirect URI. For the default stack in a standard AWS region, the domain is `https://gms-fdd836bc3a-ACCOUNT_ID-REGION.auth.REGION.amazoncognito.com`. For an existing deployment, find the domain in the Cognito console. The stack outputs the full redirect URI as `GoogleOAuthRedirectUri`.

The stack creates `game-maker-studio/google-oauth` in AWS Secrets Manager with placeholder credentials. After deployment, open the secret in the Secrets Manager console and replace both values with the credentials from Google Auth Platform. Saving the secret triggers an automatic Cognito update. Google sign-in becomes available once the real credentials propagate. To create the secret under a different name, pass `-c googleOAuthSecretName=your-secret-name` to CDK.

```json
{
  "clientId": "your-client-id.apps.googleusercontent.com",
  "clientSecret": "your-client-secret"
}
```

Deploying over a password-based stack replaces its browser client and requires existing users to sign in again. Workspace data is keyed by the Cognito user ID. To preserve a legacy user's workspace access, have an administrator verify and link their Google identity to their existing Cognito user before their first federated sign-in. [Link a federated user to an existing profile](https://docs.aws.amazon.com/cognito/latest/developerguide/cognito-user-pools-identity-federation-consolidate-users.html)

## Deploy from GitHub Actions

The [deployment workflow](../.github/workflows/deploy.yml) runs when a commit lands on `main`, including pull request merges. Add the following under **Settings → Secrets and variables → Actions** in the GitHub repository.

| Type | Name | Value |
| --- | --- | --- |
| Secret | `AWS_ACCESS_KEY_ID` | Access key ID for the AWS deployment identity |
| Secret | `AWS_SECRET_ACCESS_KEY` | Secret access key for that identity |
| Secret | `AWS_SESSION_TOKEN` | Session token if you supply temporary credentials |
| Variable | `AWS_REGION` | Target AWS region, for example `us-east-2` |
| Variable | `WORKER_REPOSITORY` | Existing ECR repository name |
| Variable | `WORKER_IMAGE` | ECR tag or digest. Defaults to `latest` |
| Variable | `ALLOW_LOCAL_FRONTEND` | Set to `true` to allow the local Vite callback. Defaults to `false` |
| Variable | `GITHUB_APP_SECRET_NAME` | Optional override for `game-maker-studio/github-app` |
| Variable | `GOOGLE_OAUTH_SECRET_NAME` | Optional override for `game-maker-studio/google-oauth` |

Bootstrap the target AWS account and region once before the first deployment. The deployment identity needs access to the CDK bootstrap roles. Keep the GitHub App and Google OAuth credentials in AWS Secrets Manager as described above. [AWS CDK bootstrapping guide](https://docs.aws.amazon.com/cdk/v2/guide/bootstrapping-env.html)

## Deploy to AWS

Configure AWS credentials and a region using your normal AWS CLI profile. Install all three packages so CDK can bundle the Lambda entry points and build the frontend. Replace the example repository and image tag with your existing ECR coordinates. Deploy with an image digest instead of a tag when you want to pin the worker version.

```sh
npm ci
npm --prefix ../backend ci
npm --prefix ../frontend ci
npm run synth -- -c workerRepository=game-maker-worker -c workerImage=release-1
npx cdk bootstrap -c workerRepository=game-maker-worker -c workerImage=release-1
npm run deploy -- -c workerRepository=game-maker-worker -c workerImage=release-1
```

Optional CDK context includes `workerArch` (`X86_64` or `ARM64`), `workerCpu`, `workerMemory` (MiB), and `workerCommand` (a JSON string array that replaces Docker CMD). AWS Fargate requires a supported CPU and memory pair. [Fargate task definition reference](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html)

The stack outputs `WebsiteUrl`, `GoogleOAuthRedirectUri`, `UserPoolId`, `BuildWorkflowArn`, `WorkerLogGroup`, and `WorkflowDeadLetterQueue`.

The synth and deploy scripts build the frontend before invoking CDK. Add `-c allowLocalFrontend=true` on deploy to register the local Vite origin with Cognito.

To verify a deployment, select **Sign in with Google** and confirm that you return to the workspace. Create a project and ticket, submit a run with your image and test credentials, and download the executable from **Builds & downloads**.
