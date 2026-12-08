import { listBuilds } from '../handlers/builds.ts';
import { reply, RequestError } from '../http.ts';
import type { CreateRepository, HttpEvent, WorkspaceStore } from '../types.ts';
import { routeProjects } from './projects.ts';

/** Connects the HTTP adapters to the workspace routers and their dependencies. */
export function createHandler(store: WorkspaceStore, createRepository: CreateRepository) {
  /** Authenticates the request and maps handler failures to JSON responses. */
  return async (event: HttpEvent) => {
    try {
      const owner = event.requestContext?.authorizer?.jwt?.claims?.sub;
      if (!owner) throw new RequestError(401, 'Sign in to access your workspace.');
      const method = event.requestContext?.http?.method;
      const parts = event.rawPath.split('/').filter(Boolean);
      if (parts.shift() !== 'api') throw new RequestError(404, 'Route not found.');

      const [resource] = parts;
      if (resource === 'builds' && parts.length === 1 && method === 'GET') {
        return reply(200, await listBuilds(store, owner));
      }
      if (resource === 'projects') return await routeProjects(event, method, parts.slice(1), owner, store, createRepository);
      throw new RequestError(404, 'Route not found.');
    } catch (error) {
      if (error instanceof RequestError) return reply(error.status, { message: error.message });
      console.error('API request failed', {
        requestId: event.requestContext?.requestId, error: error instanceof Error ? error.name : undefined,
      });
      return reply(500, { message: 'Something went wrong. Please try again.' });
    }
  };
}
