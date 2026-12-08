# Game Maker Studio frontend

This package contains the React workspace and its Vite development server. Run the commands below from `frontend/` with Node.js 22.12+ in the 22.x series, or Node.js 24+.

## Run with the local backend

Start the [local backend](../backend/README.md#run-locally) in a separate terminal and create `.env.local` in `frontend/`.

```dotenv
WORKSPACE_BACKEND_URL=http://127.0.0.1:3001
```

```sh
npm ci
npm run dev
```

Open `http://localhost:5173/`. Vite proxies `/config.json` and `/api/*` to the local backend, and the workspace opens without Cognito sign-in. Local data resets when the backend restarts.

## Run with the AWS backend

Set `WORKSPACE_BACKEND_URL` in `.env.local` to the deployed stack's `WebsiteUrl` origin and restart Vite. Deploy with `-c allowLocalFrontend=true` to register `http://localhost:5173/` as a Cognito callback and sign-out URL. Select **Sign in with Google** and use an account eligible for the stack's Google OAuth app. Project edits and build submissions affect that AWS stack. See the [Google sign-in setup](../infra/README.md#configure-google-sign-in).

## Production build

```sh
npm run build
```

The build checks TypeScript before Vite writes the static site to `frontend/dist/`. The CDK deployment publishes that directory and supplies the production `config.json`.

## Browser smoke test

On Windows with Chrome installed in its default location, run `npm run test:smoke` from `frontend/`. The test starts a mocked backend and Vite, then exercises the workspace in headless Chrome.
