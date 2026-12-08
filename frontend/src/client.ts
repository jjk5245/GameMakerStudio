import { UserManager, WebStorageStateStore } from 'oidc-client-ts';
import type { RequestBody } from './types';

type Method = 'GET' | 'POST' | 'PATCH';
type WorkspaceRequest = <Result>(path: string, method?: Method, body?: RequestBody) => Promise<Result>;

export interface Session {
  email?: string;
  local?: boolean;
  request: WorkspaceRequest;
  login?: () => Promise<void>;
  logout?: () => Promise<void>;
}

export type WorkspaceSession = Session & { email: string };

interface WorkspaceConfig {
  mode?: string;
  token?: string;
  issuer?: string;
  clientId?: string;
  loginDomain?: string;
}

/** Turns an unexpected rejection into a user-facing message. */
export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

/** Sends a same-origin workspace request and validates the JSON response. */
async function workspaceRequest<Result>(token: string, path: string, method: Method = 'GET', body?: RequestBody, unauthorizedMessage = 'Your session is no longer authorized. Sign in again to continue.') {
  const response = await fetch(`/api${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => { throw new Error('Could not reach the workspace API. Try again.'); });
  // A misconfigured proxy can return the app shell in place of JSON.
  const result = await response.json().catch(() => null);
  if (response.status === 401) throw new Error(unauthorizedMessage);
  if (!response.ok) throw new Error(result?.message ?? 'The workspace request failed. Try again.');
  if (result === null) throw new Error('The workspace API returned an invalid response.');
  // Each caller supplies the response type for its endpoint after transport checks pass.
  return result as Result;
}

/** Loads workspace configuration and establishes a local or Google-backed Cognito session. */
export async function connect(): Promise<Session> {
  const response = await fetch('/config.json', { cache: 'no-store' }).catch(() => null);
  const config: WorkspaceConfig | null = response?.ok ? await response.json().catch(() => null) : null;
  // Vite removes this development session branch from the production bundle.
  if (import.meta.env.DEV && config?.mode === 'local' && config.token) {
    const token = config.token;
    return {
      local: true, email: 'Local workspace',
      /** Uses the local API token for this server process. */
      request<Result>(path: string, method?: Method, body?: RequestBody) {
        return workspaceRequest<Result>(token, path, method, body, 'Reload the local workspace to reconnect.');
      },
    };
  }
  if (!config?.issuer || !config?.clientId || !config?.loginDomain) {
    throw new Error(import.meta.env.DEV
      ? 'Workspace configuration is unavailable. Check WORKSPACE_BACKEND_URL and restart Vite after changing it.'
      : 'The workspace configuration is unavailable.');
  }
  const { issuer, clientId, loginDomain } = config;
  const home = `${window.location.origin}/`;
  const manager = new UserManager({
    authority: issuer,
    client_id: clientId,
    redirect_uri: home,
    response_type: 'code',
    scope: 'openid email',
    loadUserInfo: false,
    automaticSilentRenew: true,
    userStore: new WebStorageStateStore({ store: window.sessionStorage }),
  });
  const params = new URLSearchParams(window.location.search);
  if (params.has('code') || params.has('error')) {
    // Remove the one-time authorization code after handling the redirect.
    try {
      await manager.signinRedirectCallback();
    } finally {
      window.history.replaceState({}, '', home);
    }
  }

  /** Refreshes an expired Cognito session before sending a workspace request. */
  async function request<Result>(path: string, method?: Method, body?: RequestBody) {
    let user = await manager.getUser();
    if (user?.expired) user = await manager.signinSilent().catch(() => null);
    if (!user?.access_token) throw new Error('Your session expired. Sign in again to continue.');
    return workspaceRequest<Result>(user.access_token, path, method, body);
  }

  /** Clears the browser session and ends the Cognito managed-login session. */
  async function logout() {
    await manager.removeUser();
    const domain = new URL(loginDomain);
    const url = new URL('/logout', domain);
    url.search = new URLSearchParams({ client_id: clientId, logout_uri: home }).toString();
    window.location.assign(url);
  }

  /** Sends the user directly to Google through Cognito's authorization endpoint. */
  function login() {
    return manager.signinRedirect({ extraQueryParams: { identity_provider: 'Google' } });
  }

  const user = await manager.getUser();
  return { request, login, logout, email: user?.profile.email ?? user?.profile.sub };
}
