import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { createServer as httpServer } from 'node:http';
import { basename, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { createServer } from 'vite';

const objects = { projects: [], tickets: [], features: [], builds: [] };
const calls = [];
let failBuilds = true;
const clientId = 'test-client';

/** Supplies a temporary backend and verifies forwarded authentication. */
const backend = httpServer(async (req, res) => {
  let result;
  const path = new URL(req.url, issuer).pathname;
  if (path === '/config.json') result = { issuer, clientId, loginDomain: issuer };
  // Stub Cognito discovery and capture the outbound authorization URL locally.
  else if (path === '/.well-known/openid-configuration') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    result = { issuer, authorization_endpoint: `${issuer}/oauth2/authorize` };
  } else if (path === '/oauth2/authorize') {
    // Use an inline favicon so Chrome needs no asset request at the mock login origin.
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><link rel="icon" href="data:,"><title>Mock Cognito authorization</title>');
    return;
  } else {
    calls.push([req.method, req.url, req.headers.authorization]);
    if (req.headers.authorization !== 'Bearer test-token') res.statusCode = 401;
    else if (req.method === 'GET') {
      if (req.url === '/api/projects') result = objects.projects;
      if (req.url === '/api/projects/project') result = { project: objects.projects[0], tickets: objects.tickets, features: objects.features };
      if (req.url === '/api/builds') {
        if (failBuilds) { res.statusCode = 503; result = { message: 'Build backend unavailable' }; }
        else result = objects.builds;
      }
    } else {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const fields = JSON.parse(raw);
      const createdAt = new Date().toISOString();
      if (req.url === '/api/projects') {
        // Mirror the API contract and check the form uploads an encoded logo.
        assert.equal('githubToken' in fields, false);
        assert.match(fields.requestId, /^[a-f0-9-]{36}$/);
        assert.equal('repository' in fields, false);
        assert.match(fields.logo, /^data:image\/(webp|png);base64,/);
        const { requestId, ...project } = fields;
        result = { ...project, repository: 'https://github.com/org/game', id: 'project', createdAt };
        objects.projects.push(result);
      }
      if (req.url.endsWith('/features')) {
        result = { ...fields, id: 'feature', createdAt };
        objects.features.push(result);
      }
      if (req.url.endsWith('/tickets')) {
        result = { ...fields, id: 'ticket', createdAt };
        objects.tickets.push(result);
      }
      if (req.url.endsWith('/jobs')) {
        assert.match(fields.requestId, /^[a-f0-9-]{36}$/);
        assert.equal('githubToken' in fields, false);
        result = { id: 'job', status: 'queued', ticketTitle: objects.tickets[0].title, projectName: objects.projects[0].name, createdAt };
        objects.builds.push(result);
      }
    }
  }
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(result ?? { message: 'unexpected request' }));
});

/** Waits for the browser or UI to reach an observable condition. */
async function until(fn) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await wait(150);
  }
  throw new Error('Timed out waiting for ' + fn.toString());
}

await new Promise(resolve => backend.listen(0, '127.0.0.1', resolve));
const issuer = 'http://127.0.0.1:' + backend.address().port;
process.env.WORKSPACE_BACKEND_URL = issuer;
// Use the next available port if the developer already has Vite running.
const vite = await createServer({ server: { strictPort: false } });
await vite.listen();
const profileRoot = await realpath(tmpdir());
const profile = await mkdtemp(join(profileRoot, 'gms-smoke-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', '--disable-background-networking', 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
let ws;
const errors = [];
try {
  const debugging = await until(() => readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => ''));
  const targets = await (await fetch('http://127.0.0.1:' + debugging.split('\n')[0] + '/json/list')).json();
  ws = new WebSocket(targets.find(item => item.type === 'page').webSocketDebuggerUrl);
  await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', event => {
    const data = JSON.parse(event.data);
    if (data.id) pending.get(data.id)?.(data);
    if (data.method === 'Runtime.exceptionThrown') errors.push(data.params.exceptionDetails.exception?.description);
    if (data.method === 'Runtime.consoleAPICalled' && data.params.type === 'error') errors.push(data.params.args.map(arg => arg.value ?? arg.description).join(' '));
  });
  /** Sends a Chrome DevTools command and resolves its matching reply. */
  function send(method, params = {}) {
    const index = ++id;
    return new Promise((resolve, reject) => {
      pending.set(index, message => {
        pending.delete(index);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      });
      ws.send(JSON.stringify({ id: index, method, params }));
    });
  }
  /** Runs a page expression and surfaces any browser exception. */
  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }
  /** Waits until the requested text is visible. */
  async function has(text) {
    await until(() => evaluate('document.body.innerText.includes(' + JSON.stringify(text) + ')').catch(() => false));
  }
  /** Activates a visible control with the given text. */
  async function click(text, selector = 'button,[role="button"],[role="tab"]') {
    await until(() => evaluate(`(() => {
      const node = [...document.querySelectorAll(${JSON.stringify(selector)})]
        .find(item => item.getClientRects().length && item.textContent.trim() === ${JSON.stringify(text)});
      if (!node || node.disabled) return false;
      node.click(); return true;
    })()`));
  }
  /** Sets an editor field through its native setter and dispatches the input event. */
  async function fill(name, value) {
    await evaluate(`(() => {
      const field = document.querySelector('[name="${name}"]');
      const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(field, ${JSON.stringify(value)});
      field.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
  }
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: vite.resolvedUrls.local[0] });
  await has('Sign in with Google');
  assert.equal(calls.length, 0);
  await click('Sign in with Google');
  const redirect = new URL(await until(async () => {
    const url = await evaluate('location.href').catch(() => '');
    return url.startsWith(`${issuer}/oauth2/authorize?`) && url;
  }));
  assert.equal(redirect.searchParams.get('identity_provider'), 'Google');
  assert.equal(redirect.searchParams.get('redirect_uri'), vite.resolvedUrls.local[0]);
  assert.equal(redirect.searchParams.get('code_challenge_method'), 'S256');
  await send('Page.navigate', { url: vite.resolvedUrls.local[0] });
  await has('Sign in with Google');
  // Seed only this test browser's session so the API exercise can run without an AWS account.
  await evaluate(`sessionStorage.setItem(${JSON.stringify(`oidc.user:${issuer}:${clientId}`)}, ${JSON.stringify(JSON.stringify({
    access_token: 'test-token', token_type: 'Bearer', profile: { sub: 'test', email: 'test@example.com' },
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  }))})`);
  await send('Page.reload');
  await has('Create your first project');
  await click('Builds & downloads');
  await has('Build backend unavailable');
  assert.equal(await evaluate("document.body.innerText.includes('No builds yet')"), false);
  failBuilds = false;
  await click('Retry');
  await has('No builds yet');
  await click('New project');
  await has('Logo');
  await fill('name', 'Smoke-test project');
  // Supply a PNG through the actual file input so Chrome exercises the logo encoder.
  await evaluate(`(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 10, height: 10 });
    const blob = await new Promise(resolve => canvas.toBlob(resolve));
    const files = new DataTransfer();
    files.items.add(new File([blob], 'logo.png', { type: 'image/png' }));
    document.querySelector('[name="logo"]').files = files.files;
    return true;
  })()`);
  await click('Create project');
  await has('Smoke-test project');
  await has('Backlog');
  await until(() => evaluate("Array.from(document.images).some(img => img.src.startsWith('data:image/') && img.naturalWidth > 0)"));
  await click('Features');
  await has('No features yet');
  await click('New feature');
  await fill('title', 'Smoke-test feature');
  await click('Create feature');
  await has('Smoke-test feature');
  await click('Board');
  await click('New ticket');
  await fill('title', 'Smoke-test ticket');
  await click('Create ticket');
  await has('Smoke-test ticket');
  assert.equal(objects.tickets[0].status, 'backlog');
  assert.equal(objects.tickets[0].priority, 'medium');
  assert.equal(objects.tickets[0].featureId, '');
  await evaluate("Array.from(document.querySelectorAll('.MuiCardActionArea-root')).find(el => el.textContent.includes('Smoke-test ticket')).click()");
  await click('Run agent');
  await fill('agentToken', 'test-agent');
  await click('Queue build');
  await has('Build submitted.');
  await has('Queued');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate("document.querySelector('[aria-label=\"Open navigation\"]').click()");
  await click('Smoke-test project', '.MuiListItemText-primary');
  await has('Backlog');
  assert.ok(calls.every(call => call[2] === 'Bearer test-token'));
  assert.deepEqual(errors, []);
  console.log('Browser smoke passed: sign-in gate, authenticated Vite proxy, empty/error/retry states, and project, feature, ticket, and build mutations.');
} catch (error) {
  console.error('Browser errors', errors);
  console.error('Backend calls', calls);
  throw error;
} finally {
  ws?.close();
  chrome.kill();
  await vite.close();
  backend.close();
  await wait(500);
  // Restrict recursive cleanup to the temporary Chrome profile created for this run.
  const resolvedProfile = await realpath(profile).catch(() => '');
  if (dirname(resolvedProfile) === profileRoot && basename(resolvedProfile).startsWith('gms-smoke-')) {
    await rm(resolvedProfile, { recursive: true, force: true }).catch(() => {});
  }
}
