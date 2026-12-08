import { randomUUID } from 'node:crypto';
import { RequestError } from '../http.ts';
import type { RecordKey, RecordValues, WorkspaceRecord, WorkspaceStore } from '../types.ts';

const artifactLifetime = 30 * 24 * 60 * 60 * 1000;

/** Removes internal identifiers and reflects the bucket's download retention window. */
export function view({ pk, sk, buildOwner, buildOrder, githubRepositoryId, ...record }: WorkspaceRecord) {
  if (record.status === 'succeeded' && record.updatedAt && Date.now() - Date.parse(record.updatedAt) >= artifactLifetime) {
    return { ...record, status: 'expired', message: 'The 30-day download window has ended.' };
  }
  return record;
}

/** Reads a record within the authenticated user's partition or returns a 404. */
export async function requireRecord(store: WorkspaceStore, key: RecordKey, kind: string) {
  const item = await store.read(key);
  if (!item) throw new RequestError(404, `${kind} not found.`);
  return item;
}

/** Saves a newly created project, feature, or ticket under its owner. */
export async function create(store: WorkspaceStore, pk: string, prefix: string, values: RecordValues, id: string = randomUUID()) {
  const createdAt = new Date().toISOString();
  const item = { pk, sk: `${prefix}#${id}`, id, createdAt, updatedAt: createdAt, ...values };
  await store.put(item);
  return view(item);
}

/** Applies a validated edit or returns 404 if the record is missing. */
export async function update(store: WorkspaceStore, key: RecordKey, values: RecordValues, kind: string) {
  const item = await store.update(key, values);
  if (!item) throw new RequestError(404, `${kind} not found.`);
  return view(item);
}
