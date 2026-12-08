import { saveFeature } from '../handlers/features.ts';
import { parseBody, reply, RequestError, uuid } from '../http.ts';
import type { HttpEvent, WorkspaceStore } from '../types.ts';

/** Matches feature creation and editing routes inside the authorized project. */
export async function routeFeatures(event: HttpEvent, method: string | undefined, parts: string[], store: WorkspaceStore, pk: string) {
  if (parts.length === 0 && method === 'POST') return reply(201, await saveFeature(store, pk, parseBody(event)));
  if (parts.length === 1 && method === 'PATCH' && uuid.test(parts[0])) {
    return reply(200, await saveFeature(store, pk, parseBody(event), parts[0]));
  }
  throw new RequestError(404, 'Route not found.');
}
