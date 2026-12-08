import { sign } from 'node:crypto';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { RequestError } from './http.ts';

const secrets = new SecretsManagerClient({});

/** Reads the app credentials from Secrets Manager in AWS or from the local backend environment. */
async function appConfig() {
  try {
    const secretId = process.env.GITHUB_APP_SECRET;
    const raw = secretId
      ? (await secrets.send(new GetSecretValueCommand({ SecretId: secretId }))).SecretString
      : process.env.GITHUB_APP_CONFIG;
    const { appId, installationId, organization, privateKey } = JSON.parse(raw ?? '');
    if (/^\d+$/.test(appId) && /^\d+$/.test(installationId)
        && typeof organization === 'string' && /^[a-z\d-]{1,39}$/i.test(organization)
        && typeof privateKey === 'string' && privateKey) {
      return { appId: String(appId), installationId, organization: organization.toLowerCase(), privateKey };
    }
  } catch {
    // Keep secret retrieval and parsing errors out of the workspace responses.
  }
  throw new RequestError(503, 'Workspace GitHub access is unavailable. Contact your workspace administrator.');
}

/** Calls only the GitHub API and bounds each credential-bearing request. */
async function github(path: string, token: string, body?: object) {
  try {
    return await fetch(`https://api.github.com${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2026-03-10',
      },
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new RequestError(502, 'Could not reach GitHub. Try again.');
  }
}

/** Signs a short-lived app JWT and exchanges it for an installation token with the requested scope. */
async function installationToken(config: Awaited<ReturnType<typeof appConfig>>, scope: { permissions: Record<string, 'write'>; repository_ids?: number[] }) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  // Backdate the issued-at time to allow for clock skew between AWS and GitHub.
  const claims = Buffer.from(JSON.stringify({ iat: now - 60, exp: now + 540, iss: config.appId })).toString('base64url');
  const message = `${header}.${claims}`;
  let signature;
  try {
    signature = sign('RSA-SHA256', Buffer.from(message), config.privateKey).toString('base64url');
  } catch {
    throw new RequestError(503, 'Workspace GitHub access is unavailable. Contact your workspace administrator.');
  }
  const response = await github(`/app/installations/${config.installationId}/access_tokens`, `${message}.${signature}`, scope);
  const result = (response.ok ? await response.json().catch(() => null) : null) as { token?: unknown } | null;
  if (typeof result?.token !== 'string' || !result.token) {
    throw new RequestError(502, 'GitHub could not authorize the workspace. Contact your workspace administrator.');
  }
  return result.token;
}

/** Creates or recovers a private repository under the workspace's configured organization. */
export async function createGitHubRepository(name: string) {
  const config = await appConfig();
  const token = await installationToken(config, { permissions: { administration: 'write' } });
  const repository = `https://github.com/${config.organization}/${name}`;
  // An initial commit gives the worker a default branch to clone and push to.
  let response = await github(`/orgs/${config.organization}/repos`, token, { name, private: true, auto_init: true });
  if (response.status === 422) {
    // The first call may have succeeded before its project record was committed.
    response = await github(`/repos/${config.organization}/${name}`, token);
  }
  const repo = (response.ok ? await response.json().catch(() => null) : null) as { private?: unknown; html_url?: unknown; id?: unknown } | null;
  if (repo?.private !== true || typeof repo.html_url !== 'string' || repo.html_url.toLowerCase() !== repository
      || typeof repo.id !== 'number' || !Number.isSafeInteger(repo.id) || repo.id < 1) {
    throw new RequestError(502, 'Could not confirm the GitHub repository. Try again.');
  }
  return { repository: repo.html_url, githubRepositoryId: repo.id };
}

/** Gives one worker permission to clone and push to its project repository. */
export async function githubPushToken(repositoryId: number) {
  if (!Number.isSafeInteger(repositoryId) || repositoryId < 1) {
    throw new Error('A verified GitHub repository ID is required.');
  }
  return installationToken(await appConfig(), { repository_ids: [repositoryId], permissions: { contents: 'write' } });
}
