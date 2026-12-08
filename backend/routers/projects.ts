import { createProject, listProjects, readProject, updateProject } from '../handlers/projects.ts';
import { requireRecord } from '../handlers/records.ts';
import { parseBody, reply, RequestError, uuid } from '../http.ts';
import type { CreateRepository, HttpEvent, WorkspaceStore } from '../types.ts';
import { routeFeatures } from './features.ts';
import { routeTickets } from './tickets.ts';

/** Matches project routes and checks ownership before dispatching nested resources. */
export async function routeProjects(
  event: HttpEvent, method: string | undefined, parts: string[], owner: string,
  store: WorkspaceStore, createRepository: CreateRepository,
) {
  const userPk = `USER#${owner}`;
  if (parts.length === 0) {
    if (method === 'GET') return reply(200, await listProjects(store, userPk));
    if (method === 'POST') return reply(201, await createProject(store, createRepository, userPk, parseBody(event)));
  }
  const [projectId, section] = parts;
  if (!projectId || !uuid.test(projectId)) throw new RequestError(404, 'Route not found.');

  const projectKey = { pk: userPk, sk: `PROJECT#${projectId}` };
  const project = await requireRecord(store, projectKey, 'Project');
  const pk = `${userPk}#PROJECT#${projectId}`;
  if (parts.length === 1 && method === 'GET') return reply(200, await readProject(store, project, pk));
  if (parts.length === 1 && method === 'PATCH') {
    return reply(200, await updateProject(store, projectKey, parseBody(event)));
  }
  if (section === 'features') return routeFeatures(event, method, parts.slice(2), store, pk);
  if (section === 'tickets') return routeTickets(event, method, parts.slice(2), { store, owner, pk, project });
  throw new RequestError(404, 'Route not found.');
}
