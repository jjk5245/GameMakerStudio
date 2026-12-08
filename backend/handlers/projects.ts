import { createHash, randomUUID } from 'node:crypto';
import { field, RequestError, uuid } from '../http.ts';
import type { CreateRepository, RecordKey, RequestBody, WorkspaceRecord, WorkspaceStore } from '../types.ts';
import { create, requireRecord, update, view } from './records.ts';

/** Accepts a small raster data URL for storage alongside the project. */
function projectLogo(body: RequestBody) {
  const value = field(body, 'logo', 65560, false);
  if (value === '') return value;
  const match = /^data:image\/(png|jpeg|webp);base64,([a-z\d+/]+={0,2})$/i.exec(value);
  const bytes = match ? Buffer.from(match[2], 'base64') : undefined;
  if (!match || !bytes || bytes.length > 48 * 1024 || bytes.toString('base64') !== match[2]) {
    throw new RequestError(400, 'Use a PNG, JPEG, or WebP logo up to 48 KB.');
  }
  // Check the file signature as well as the MIME type before sending the logo to browsers.
  const signatures: Record<string, boolean> = {
    png: bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
    jpeg: bytes.subarray(0, 3).toString('hex') === 'ffd8ff',
    webp: bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP',
  };
  if (!signatures[match[1].toLowerCase()]) throw new RequestError(400, 'The selected file is not a supported logo image.');
  return value;
}

/** Provisions a GitHub repository before saving a project in the user's workspace. */
export async function createProject(store: WorkspaceStore, createRepository: CreateRepository, pk: string, body: RequestBody) {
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
    if (!(error instanceof Error) || error.name !== 'ConditionalCheckFailedException') throw error;
    // Another invocation saved this request while GitHub was responding.
    return view(await requireRecord(store, key, 'Project'));
  }
}

/** Lists the projects owned by the signed-in user. */
export async function listProjects(store: WorkspaceStore, pk: string) {
  return (await store.list(pk, 'PROJECT#')).map(view);
}

/** Loads the planning records for an already authorized project. */
export async function readProject(store: WorkspaceStore, project: WorkspaceRecord, pk: string) {
  const [features, tickets] = await Promise.all([store.list(pk, 'FEATURE#'), store.list(pk, 'TICKET#')]);
  return { project: view(project), features: features.map(view), tickets: tickets.map(view) };
}

/** Applies approved project settings without changing its repository. */
export function updateProject(store: WorkspaceStore, key: RecordKey, body: RequestBody) {
  return update(store, key, {
    ...('name' in body && { name: field(body, 'name', 80) }),
    ...('description' in body && { description: field(body, 'description', 1000, false) }),
    ...('logo' in body && { logo: projectLogo(body) }),
  }, 'Project');
}
