import { field } from '../http.ts';
import type { RequestBody, WorkspaceStore } from '../types.ts';
import { create, update } from './records.ts';

/** Creates a feature or replaces its planning fields when editing an existing feature. */
export function saveFeature(store: WorkspaceStore, pk: string, body: RequestBody, id?: string) {
  const values = { title: field(body, 'title', 100), description: field(body, 'description', 2000, false) };
  return id ? update(store, { pk, sk: `FEATURE#${id}` }, values, 'Feature') : create(store, pk, 'FEATURE', values);
}
