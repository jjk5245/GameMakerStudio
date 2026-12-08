import { createHash, randomUUID } from 'node:crypto';

const stages = ['backlog', 'planned', 'in_progress', 'done'];
const priorities = ['low', 'medium', 'high'];
export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const jobIdPattern = /^[0-9a-f]{40}$/;
const artifactLifetime = 30 * 24 * 60 * 60 * 1000;

/** Converts an expected request error to an HTTP response without exposing AWS details. */
export class RequestError extends Error {
  /** Carries the status code for a request failure that can be shown to the client. */
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Returns JSON and prevents caching of customer and build data. */
export function reply(statusCode, value) {
  return { statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(value) };
}

/** Validates request text before storage or passage to the worker environment. */
export function field(body, name, max, required = true, preserveWhitespace = false) {
  const value = body[name] ?? '';
  if (typeof value !== 'string' || (required && !value.trim()) || value.includes('\0') || value.length > max) {
    throw new RequestError(400, `${name} must be ${required ? 'non-empty and ' : ''}at most ${max} characters.`);
  }
  return preserveWhitespace ? value : value.trim();
}

/** Accepts a small raster data URL for storage alongside the project. */
function projectLogo(body) {
  const value = field(body, 'logo', 65560, false);
  if (value === '') return value;
  const match = /^data:image\/(png|jpeg|webp);base64,([a-z\d+/]+={0,2})$/i.exec(value);
  const bytes = match && Buffer.from(match[2], 'base64');
  if (!bytes || bytes.length > 48 * 1024 || bytes.toString('base64') !== match[2]) {
    throw new RequestError(400, 'Use a PNG, JPEG, or WebP logo up to 48 KB.');
  }
  // Check the file signature as well as the MIME type before sending the logo to browsers.
  const signatures = {
    png: bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
    jpeg: bytes.subarray(0, 3).toString('hex') === 'ffd8ff',
    webp: bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP',
  };
  if (!signatures[match[1].toLowerCase()]) throw new RequestError(400, 'The selected file is not a supported logo image.');
  return value;
}

/** Requires an object payload and rejects malformed JSON. */
function parseBody(event) {
  let body;
  try {
    body = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString() : event.body ?? '{}');
  } catch {
    throw new RequestError(400, 'Request body must be valid JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new RequestError(400, 'Request body must be a JSON object.');
  return body;
}

/** Removes internal identifiers and reflects the bucket's download retention window. */
function view({ pk, sk, buildOwner, buildOrder, githubRepositoryId, ...record }) {
  if (record.status === 'succeeded' && Date.now() - Date.parse(record.updatedAt) >= artifactLifetime) {
    return { ...record, status: 'expired', message: 'The 30-day download window has ended.' };
  }
  return record;
}

/** Reads a record within the authenticated user's partition or returns a 404. */
async function requireRecord(store, key, kind) {
  const item = await store.read(key);
  if (!item) throw new RequestError(404, `${kind} not found.`);
  return item;
}

/** Saves a newly created project, feature, or ticket under its owner. */
async function create(store, pk, prefix, values, id = randomUUID()) {
  const createdAt = new Date().toISOString();
  const item = { pk, sk: `${prefix}#${id}`, id, createdAt, updatedAt: createdAt, ...values };
  await store.put(item);
  return view(item);
}

/** Provisions a GitHub repository before saving a project in the user's workspace. */
async function createProject(store, createRepository, pk, body) {
  const id = 'requestId' in body ? field(body, 'requestId', 36).toLowerCase() : randomUUID();
  if (!uuid.test(id)) throw new RequestError(400, 'requestId must be a UUID.');
  const key = { pk, sk: `PROJECT#${id}` };
  const existing = await store.read(key);
  if (existing) return view(existing);

  const name = field(body, 'name', 80);
  const description = field(body, 'description', 1000, false);
  const logo = projectLogo(body);
  // Derive the same GitHub name across retries and let separate projects share a display name.
  const slug = name.toLowerCase().replace(/[^a-z\d]+/g, '-').slice(0, 70).replace(/^-|-$/g, '') || 'game';
  const suffix = createHash('sha256').update(JSON.stringify([pk, id])).digest('hex').slice(0, 24);
  const repo = await createRepository(`${slug}-${suffix}`);
  try {
    return await create(store, pk, 'PROJECT', { name, description, logo, ...repo }, id);
  } catch (error) {
    if (error.name !== 'ConditionalCheckFailedException') throw error;
    // Another invocation saved this request while GitHub was responding.
    return view(await requireRecord(store, key, 'Project'));
  }
}

/** Applies a validated edit or returns 404 if the record is missing. */
async function update(store, key, values, kind) {
  const item = await store.update(key, values);
  if (!item) throw new RequestError(404, `${kind} not found.`);
  return view(item);
}

/** Restricts ticket mutations to supported planning fields and validates feature membership. */
async function ticketFields(store, body, pk, creating) {
  const values = {};
  if (creating || 'title' in body) values.title = field(body, 'title', 100);
  if (creating || 'description' in body) values.description = field(body, 'description', 4000, false);
  if (creating || 'status' in body) {
    values.status = body.status ?? 'backlog';
    if (!stages.includes(values.status)) throw new RequestError(400, 'Choose a valid ticket status.');
  }
  if (creating || 'priority' in body) {
    values.priority = body.priority ?? 'medium';
    if (!priorities.includes(values.priority)) throw new RequestError(400, 'Choose a valid ticket priority.');
  }
  if (creating || 'featureId' in body) {
    values.featureId = field(body, 'featureId', 36, false);
    if (values.featureId) await requireRecord(store, { pk, sk: `FEATURE#${values.featureId}` }, 'Feature');
  }
  return values;
}

/** Creates a route handler using the workspace store and repository service. */
export function createHandler(store, createRepository) {
  return event => route(event, store, createRepository);
}

/** Routes customer requests using the owner identity supplied by the HTTP adapter. */
async function route(event, store, createRepository) {
  try {
    const owner = event.requestContext?.authorizer?.jwt?.claims?.sub;
    if (!owner) throw new RequestError(401, 'Sign in to access your workspace.');
    const method = event.requestContext.http.method;
    const parts = event.rawPath.split('/').filter(Boolean);
    if (parts.shift() !== 'api') throw new RequestError(404, 'Route not found.');
    const [resource, projectId, section, recordId, action, id, leaf] = parts;
    const userPk = `USER#${owner}`;

    if (resource === 'builds' && parts.length === 1 && method === 'GET') return reply(200, (await store.recentBuilds(owner)).map(view));
    if (resource === 'projects' && parts.length === 1) {
      if (method === 'GET') return reply(200, (await store.list(userPk, 'PROJECT#')).map(view));
      if (method === 'POST') {
        return reply(201, await createProject(store, createRepository, userPk, parseBody(event)));
      }
    }

    if (resource !== 'projects' || !uuid.test(projectId ?? '')) throw new RequestError(404, 'Route not found.');
    const project = await requireRecord(store, { pk: userPk, sk: `PROJECT#${projectId}` }, 'Project');
    const pk = `${userPk}#PROJECT#${projectId}`;
    if (parts.length === 2 && method === 'GET') {
      const [features, tickets] = await Promise.all([store.list(pk, 'FEATURE#'), store.list(pk, 'TICKET#')]);
      return reply(200, { project: view(project), features: features.map(view), tickets: tickets.map(view) });
    }
    if (parts.length === 2 && method === 'PATCH') {
      const body = parseBody(event);
      return reply(200, await update(store, { pk: userPk, sk: `PROJECT#${projectId}` }, {
        ...('name' in body && { name: field(body, 'name', 80) }),
        ...('description' in body && { description: field(body, 'description', 1000, false) }),
        ...('logo' in body && { logo: projectLogo(body) }),
      }, 'Project'));
    }
    if (section === 'features' && (parts.length === 3 || (parts.length === 4 && uuid.test(recordId)))) {
      if ((parts.length === 3 && method === 'POST') || (parts.length === 4 && method === 'PATCH')) {
        const body = parseBody(event);
        const values = { title: field(body, 'title', 100), description: field(body, 'description', 2000, false) };
        return method === 'POST'
          ? reply(201, await create(store, pk, 'FEATURE', values))
          : reply(200, await update(store, { pk, sk: `FEATURE#${recordId}` }, values, 'Feature'));
      }
    }
    if (section === 'tickets') {
      if (parts.length === 3 && method === 'POST') {
        return reply(201, await create(store, pk, 'TICKET', await ticketFields(store, parseBody(event), pk, true)));
      }
      if (!uuid.test(recordId ?? '')) throw new RequestError(404, 'Ticket not found.');
      const key = { pk, sk: `TICKET#${recordId}` };
      if (parts.length === 4 && method === 'PATCH') {
        return reply(200, await update(store, key, await ticketFields(store, parseBody(event), pk, false), 'Ticket'));
      }
      if (action === 'jobs') {
        const ticket = await requireRecord(store, key, 'Ticket');
        if (parts.length === 5 && method === 'POST') return reply(202, view(await store.queueJob(parseBody(event), owner, pk, project, ticket)));
        if ((parts.length === 6 || parts.length === 7) && method === 'GET' && jobIdPattern.test(id)) {
          const job = view(await requireRecord(store, { pk, sk: `JOB#${recordId}#${id}` }, 'Build'));
          if (!leaf) return reply(200, job);
          if (leaf === 'download' && job.status === 'succeeded') {
            return reply(200, { url: await store.download(id) });
          }
          if (leaf === 'download' && job.status === 'expired') throw new RequestError(410, job.message);
          if (leaf === 'download') throw new RequestError(409, 'This build is not ready to download.');
        }
      }
    }
    throw new RequestError(404, 'Route not found.');
  } catch (error) {
    if (error instanceof RequestError) return reply(error.status, { message: error.message });
    console.error('API request failed', { requestId: event.requestContext?.requestId, error: error.name });
    return reply(500, { message: 'Something went wrong. Please try again.' });
  }
}
