import { RequestError } from '../http.ts';
import type { ProjectContext, RequestBody, WorkspaceRecord, WorkspaceStore } from '../types.ts';
import { requireRecord, view } from './records.ts';

/** Lists recent builds and reflects their download retention status. */
export async function listBuilds(store: WorkspaceStore, owner: string) {
  return (await store.recentBuilds(owner)).map(view);
}

/** Queues a build for an authorized project and ticket. */
export async function queueBuild(context: ProjectContext, ticket: WorkspaceRecord, body: RequestBody) {
  const { store, owner, pk, project } = context;
  return view(await store.queueJob(body, owner, pk, project, ticket));
}

/** Reads a build within the project's partition. */
export async function readBuild(store: WorkspaceStore, pk: string, ticketId: string, id: string) {
  return view(await requireRecord(store, { pk, sk: `JOB#${ticketId}#${id}` }, 'Build'));
}

/** Issues a download only after the build has succeeded and is within retention. */
export async function downloadBuild(store: WorkspaceStore, pk: string, ticketId: string, id: string) {
  const job = await readBuild(store, pk, ticketId, id);
  if (job.status === 'expired') throw new RequestError(410, job.message ?? 'The 30-day download window has ended.');
  if (job.status !== 'succeeded') throw new RequestError(409, 'This build is not ready to download.');
  return { url: await store.download(id) };
}
