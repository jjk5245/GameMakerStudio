import { downloadBuild, queueBuild, readBuild } from '../handlers/builds.ts';
import { requireRecord } from '../handlers/records.ts';
import { parseBody, reply, RequestError } from '../http.ts';
import type { HttpEvent, ProjectContext, RecordKey } from '../types.ts';

const jobIdPattern = /^[0-9a-f]{40}$/;

/** Matches build submission, status, and download routes for an existing ticket. */
export async function routeBuilds(
  event: HttpEvent, method: string | undefined, parts: string[], context: ProjectContext, ticketId: string, ticketKey: RecordKey,
) {
  const { store, pk } = context;
  const ticket = await requireRecord(store, ticketKey, 'Ticket');
  if (parts.length === 0 && method === 'POST') return reply(202, await queueBuild(context, ticket, parseBody(event)));

  const [id, leaf] = parts;
  if (id && jobIdPattern.test(id) && method === 'GET') {
    if (parts.length === 1) return reply(200, await readBuild(store, pk, ticketId, id));
    if (parts.length === 2 && leaf === 'download') return reply(200, await downloadBuild(store, pk, ticketId, id));
    // Keep the existing lookup order even for an unrecognized build action.
    if (parts.length === 2) await readBuild(store, pk, ticketId, id);
  }
  throw new RequestError(404, 'Route not found.');
}
