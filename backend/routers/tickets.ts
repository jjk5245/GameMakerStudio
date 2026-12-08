import { createTicket, updateTicket } from '../handlers/tickets.ts';
import { parseBody, reply, RequestError, uuid } from '../http.ts';
import type { HttpEvent, ProjectContext } from '../types.ts';
import { routeBuilds } from './builds.ts';

/** Matches ticket mutations and passes ticket-specific build requests to the build router. */
export async function routeTickets(event: HttpEvent, method: string | undefined, parts: string[], context: ProjectContext) {
  const { store, pk } = context;
  if (parts.length === 0 && method === 'POST') return reply(201, await createTicket(store, pk, parseBody(event)));
  const [ticketId, action] = parts;
  if (!ticketId || !uuid.test(ticketId)) throw new RequestError(404, 'Ticket not found.');

  const key = { pk, sk: `TICKET#${ticketId}` };
  if (parts.length === 1 && method === 'PATCH') {
    return reply(200, await updateTicket(store, key, parseBody(event)));
  }
  if (action === 'jobs') return routeBuilds(event, method, parts.slice(2), context, ticketId, key);
  throw new RequestError(404, 'Route not found.');
}
