# Game Maker Studio

Game Maker Studio is KellettAI’s workspace for planning games and assigning implementation tickets to AI agents. Customers enter a project name and can add a description and logo. The workspace provisions a private GitHub repository through its GitHub App. Customers can organize features and tickets, then run an agent from a ticket and download the resulting Windows executable.

- [Frontend](frontend/README.md) for local development, Cognito sign-in, and the production build.
- [Backend](backend/README.md) for the local API, backend tests, and worker image setup.
- [Infrastructure](infra/README.md) for CDK synthesis and AWS deployment.

The frontend, backend, and infrastructure packages use TypeScript and each provides `npm run typecheck`. Each package has its own `package.json` and lockfile. For local development, run `npm ci` in both `backend/` and `frontend/`. Start the backend with `npm run dev`, then run the same command in `frontend/` with `WORKSPACE_BACKEND_URL=http://127.0.0.1:3001` in `frontend/.env.local`.
