# Game Maker Studio backend

This package contains the Lambda handlers, local HTTP server, and optional worker upload adapter. Run the commands below from `backend/` with Node.js 22.12+ in the 22.x series, or Node.js 24+.

## Run locally

```sh
npm ci
npm run dev
```

The API listens at `http://127.0.0.1:3001`. Use `npm start` to run without file watching. Set the `PORT` environment variable to choose another port, and use the same port in the frontend configuration.

Follow the [frontend local setup](../frontend/README.md#run-with-the-local-backend) to open the local workspace. It uses an automatic development session and supports creating and editing projects, features, and tickets. Data is stored in memory and resets when the backend restarts. Agent builds and executable downloads require the deployed AWS backend.

Run `npm run typecheck` for the TypeScript check and `npm test` for the backend unit tests. The tests mock AWS SDK calls and run without AWS credentials.

## Create a project

Enter a project name and optionally a description and a PNG, JPEG, or WebP logo. The backend uses the workspace GitHub App to create a private repository with an initial README and saves the resulting URL. The App also authorizes the build worker to clone and push to that project's repository.

For local project creation, put the [GitHub App configuration](../infra/README.md#configure-github) JSON in the backend process's `GITHUB_APP_CONFIG` environment variable. For example, in PowerShell:

```powershell
$env:GITHUB_APP_CONFIG = Get-Content -Raw -LiteralPath 'C:/path/to/github-app.json'
npm run dev
```

Local workspace records reset when the process exits. Repositories created on GitHub persist.

## Connect the existing worker image

CDK references an existing private Amazon ECR repository in the deployment account and region. The image is a Linux container that produces a Windows `.exe`. The default Fargate configuration uses x86_64, 1 vCPU, 2 GiB of memory, and the image’s existing entrypoint and command.

| Environment variable | Container contract |
| --- | --- |
| `PROMPT` | The full customer prompt, including line breaks. |
| `GITHUB_REPO` | The project’s canonical GitHub HTTPS repository URL. |
| `AGENT_TOKEN` | The token for the existing agent integration. |
| `GITHUB_TOKEN` | A GitHub App installation token with write access to the project's repository. |
| `JOB_ID` | The build identifier for correlation. |
| `ARTIFACT_UPLOAD_URL` | A signed URL scoped to this build’s S3 object. |

After your existing runner produces the executable, upload the raw file with an HTTP `PUT` using `If-None-Match: *`, then exit zero. Leave a nonzero exit code if the build or upload fails. Keep credentials and the signed URL out of the worker’s logs. ECS resolves the per-run environment values from Secrets Manager at startup. [AWS ECS environment secret reference](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/secrets-envvar-secrets-manager.html)

For an image with Node.js 20+ and a command that writes a local file, run `npm run build` in `backend/` and copy the compiled module from the [optional upload adapter](worker/run-and-upload.mts) into the image. For example, in the existing Dockerfile:

```dockerfile
COPY dist/worker/run-and-upload.mjs /app/run-and-upload.mjs
ENV GAME_EXE_PATH=/app/out/game.exe
ENTRYPOINT ["node", "/app/run-and-upload.mjs", "/app/bin/run-agent"]
```

Adjust the command and output path to the existing runner. The runner receives the prompt, repository, and tokens through the environment.

See the [AWS deployment guide](../infra/README.md#deploy-to-aws) to configure the stack.

## How a build runs

1. CloudFront serves the React app and forwards API requests to API Gateway. Cognito authenticates users. Lambda uses the verified customer ID to scope DynamoDB reads and writes.
2. Submitting a run stores the prompt, agent token, and repository information in a private, encrypted S3 input object and creates a queued job. DynamoDB Streams starts one named Step Functions execution for that job.
3. The workflow generates a one-hour GitHub token scoped to that repository and creates a temporary secret and task definition, then runs the existing image on ECS Fargate. The container has no AWS task role. Its upload URL authorizes one artifact key. [Step Functions ECS integration](https://docs.aws.amazon.com/step-functions/latest/dg/connect-ecs.html)
4. After the container exits successfully, Lambda checks that the uploaded object has the Windows executable header before marking the build ready. The workflow removes the temporary secret, staged input, and task definition.
5. A customer downloading their own build receives a five-minute signed URL. Builds are retained for 30 days. A lifecycle rule expires abandoned job inputs after one day.

Each run has a one-hour ECS wait timeout. Use the Step Functions execution history and the worker log group to investigate startup failures or unsuccessful runs. The dead-letter queue receives exhausted dispatch and interruption-handler failures.
