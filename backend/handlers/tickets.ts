import { field, RequestError } from '../http.ts';
import type { RecordKey, RecordValues, RequestBody, WorkspaceStore } from '../types.ts';
import { create, requireRecord, update } from './records.ts';

const stages = ['backlog', 'planned', 'in_progress', 'done'];
const priorities = ['low', 'medium', 'high'];

/** Restricts ticket mutations to supported planning fields and validates feature membership. */
async function ticketFields(store: WorkspaceStore, body: RequestBody, pk: string, creating: boolean) {
  const values: RecordValues = {};
  if (creating || 'title' in body) values.title = field(body, 'title', 100);
  if (creating || 'description' in body) values.description = field(body, 'description', 4000, false);
  if (creating || 'status' in body) {
    values.status = body.status ?? 'backlog';
    if (!stages.some(stage => stage === values.status)) throw new RequestError(400, 'Choose a valid ticket status.');
  }
  if (creating || 'priority' in body) {
    values.priority = body.priority ?? 'medium';
    if (!priorities.some(priority => priority === values.priority)) throw new RequestError(400, 'Choose a valid ticket priority.');
  }
  if (creating || 'featureId' in body) {
    values.featureId = field(body, 'featureId', 36, false);
    if (values.featureId) await requireRecord(store, { pk, sk: `FEATURE#${values.featureId}` }, 'Feature');
  }
  return values;
}

/** Creates a ticket with defaults for omitted planning fields. */
export async function createTicket(store: WorkspaceStore, pk: string, body: RequestBody) {
  return create(store, pk, 'TICKET', await ticketFields(store, body, pk, true));
}

/** Updates only the planning fields supplied by the caller. */
export async function updateTicket(store: WorkspaceStore, key: RecordKey, body: RequestBody) {
  return update(store, key, await ticketFields(store, body, key.pk, false), 'Ticket');
}
