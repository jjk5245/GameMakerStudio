import { UserManager, WebStorageStateStore } from 'oidc-client-ts';

/** Sends a same-origin workspace request and validates the JSON response. */
async function workspaceRequest(token, path, method = 'GET', body, unauthorizedMessage = 'Your session is no longer authorized. Sign in again to continue.') {
  const response = await fetch(`/api${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => { throw new Error('Could not reach the workspace API. Try again.'); });
  // A misconfigured proxy can return the app shell in place of JSON.
  const result = await response.json().catch(() => null);
  if (response.status === 401) throw new Error(unauthorizedMessage);
  if (!response.ok) throw new Error(result?.message ?? 'The workspace request failed. Try again.');
  if (result === null) throw new Error('The workspace API returned an invalid response.');
  return result;
}

/** Loads workspace configuration and establishes a local or Google-backed Cognito session. */
export async function connect() {
  const response = await fetch('/config.json', { cache: 'no-store' }).catch(() => null);
  const config = response?.ok ? await response.json().catch(() => null) : null;
  // Vite removes this development session branch from the production bundle.
  if (import.meta.env.DEV && config?.mode === 'local' && config.token) {
    return {
      local: true, email: 'Local workspace',
      /** Uses the local API token for this server process. */
      request(path, method, body) {
        return workspaceRequest(config.token, path, method, body, 'Reload the local workspace to reconnect.');
      },
    };
  }
  if (!config?.issuer || !config?.clientId || !config?.loginDomain) {
    throw new Error(import.meta.env.DEV
      ? 'Workspace configuration is unavailable. Check WORKSPACE_BACKEND_URL and restart Vite after changing it.'
      : 'The workspace configuration is unavailable.');
  }
  const home = `${window.location.origin}/`;
  const manager = new UserManager({
    authority: config.issuer,
    client_id: config.clientId,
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
  async function request(path, method, body) {
    let user = await manager.getUser();
    if (user?.expired) user = await manager.signinSilent().catch(() => undefined);
    if (!user?.access_token) throw new Error('Your session expired. Sign in again to continue.');
    return workspaceRequest(user.access_token, path, method, body);
  }

  /** Clears the browser session and ends the Cognito managed-login session. */
  async function logout() {
    await manager.removeUser();
    const domain = new URL(config.loginDomain);
    const url = new URL('/logout', domain);
    url.search = new URLSearchParams({ client_id: config.clientId, logout_uri: home });
    window.location.assign(url);
  }

  /** Sends the user directly to Google through Cognito's authorization endpoint. */
  function login() {
    return manager.signinRedirect({ extraQueryParams: { identity_provider: 'Google' } });
  }

  const user = await manager.getUser();
  return { request, login, logout, email: user?.profile.email ?? user?.profile.sub };
}
