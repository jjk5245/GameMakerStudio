import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:http';
import { createGitHubRepository } from './github.ts';
import { createHandler } from './routers/index.ts';
import { reply, RequestError } from './http.ts';

import type { RecordKey, WorkspaceRecord } from './types.ts';

const host = '127.0.0.1';
const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535.');

const origin = `http://${host}:${port}`;
const localOrigin = `http://localhost:${port}`;
const frontendOrigin = 'http://localhost:5173';
const allowedHosts = new Set([`${host}:${port}`, `localhost:${port}`]);
const allowedOrigins = new Set([origin, localOrigin, frontendOrigin]);
const token = randomUUID();
const records = new Map<string, WorkspaceRecord>();
// Base64 project logos can exceed 64 KiB after adding the rest of the form.
const maxBodyBytes = 72 * 1024;

/** Keys records by both parts of the production primary key. */
function recordKey({ pk, sk }: RecordKey) {
  return JSON.stringify([pk, sk]);
}

/** Reports unavailable worker operations before any credentials are stored or forwarded. */
function requireCloudWorker(): never {
  throw new RequestError(501, 'Agent builds require the deployed AWS backend.');
}

// Keep local planning data in process memory and use the same validation and routes as Lambda.
const handleApi = createHandler({
  /** Looks up one item in its owner partition. */
  read(key) {
    return records.get(recordKey(key));
  },
  /** Lists the records matching a partition and sort-key prefix. */
  list(pk, prefix) {
    return [...records.values()].filter(record => record.pk === pk && record.sk.startsWith(prefix));
  },
  /** Matches the deployed store's conditional insert when a request is retried. */
  put(item) {
    const key = recordKey(item);
    if (records.has(key)) throw Object.assign(new Error(), { name: 'ConditionalCheckFailedException' });
    records.set(key, item);
  },
  /** Merges an edit into the latest record and returns it if the key exists. */
  update(key, values) {
    const id = recordKey(key);
    const item = records.get(id);
    if (!item) return undefined;
    const updated = { ...item, ...values, updatedAt: new Date().toISOString() };
    records.set(id, updated);
    return updated;
  },
  /** Returns the empty build history for this local workspace. */
  recentBuilds() {
    return [];
  },
  queueJob: requireCloudWorker,
  download: requireCloudWorker,
}, createGitHubRepository);

/** Reads a bounded body while leaving the socket open for a 413 response. */
async function readBody(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBodyBytes) {
      request.resume();
      throw new RequestError(413, 'Request body is too large.');
    }
    chunks.push(chunk);
  }
  return size ? Buffer.concat(chunks).toString('utf8') : undefined;
}

/** Accepts local requests and supplies a fixed development identity to the shared API. */
async function handleRequest(request: IncomingMessage) {
  // Reject public hostnames even when DNS points them at loopback.
  if (!allowedHosts.has(request.headers.host ?? '')
      || (request.headers.origin && !allowedOrigins.has(request.headers.origin))) {
    return reply(403, { message: 'This server is for local development.' });
  }
  const path = (request.url ?? '').split('?', 1)[0];
  if (path === '/config.json' && request.method === 'GET') {
    return reply(200, { mode: 'local', token });
  }
  if (!path.startsWith('/api/')) return reply(404, { message: 'Route not found.' });
  // The per-process token also blocks blind cross-site writes that cannot read the config.
  if (request.headers.authorization !== `Bearer ${token}`) return reply(401, { message: 'Reload the local workspace to reconnect.' });
  return handleApi({
    rawPath: path,
    body: await readBody(request),
    requestContext: {
      http: { method: request.method },
      authorizer: { jwt: { claims: { sub: 'local' } } },
    },
  });
}

/** Adapts shared JSON responses and local request errors to Node HTTP. */
async function serve(request: IncomingMessage, response: ServerResponse) {
  let result;
  try {
    result = await handleRequest(request);
  } catch (error) {
    result = error instanceof RequestError ? reply(error.status, { message: error.message })
      : reply(500, { message: 'Could not process the local request.' });
  }
  response.writeHead(result.statusCode, result.headers).end(result.body);
}

createServer(serve).listen(port, host, () => console.log(`Local Game Maker Studio API at ${origin}`));
