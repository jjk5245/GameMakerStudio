import type { HttpEvent, RequestBody } from './types.ts';

export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Converts an expected request error to an HTTP response without exposing AWS details. */
export class RequestError extends Error {
  readonly status: number;
  /** Carries the status code for a request failure that can be shown to the client. */
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Returns JSON and prevents caching of customer and build data. */
export function reply(statusCode: number, value: unknown) {
  return { statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(value) };
}

/** Validates request text before storage or passage to the worker environment. */
export function field(body: RequestBody, name: string, max: number, required = true, preserveWhitespace = false) {
  const value = body[name] ?? '';
  if (typeof value !== 'string' || (required && !value.trim()) || value.includes('\0') || value.length > max) {
    throw new RequestError(400, `${name} must be ${required ? 'non-empty and ' : ''}at most ${max} characters.`);
  }
  return preserveWhitespace ? value : value.trim();
}

/** Requires an object payload and rejects malformed JSON. */
export function parseBody(event: HttpEvent): RequestBody {
  let body: unknown;
  try {
    body = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString() : event.body ?? '{}');
  } catch {
    throw new RequestError(400, 'Request body must be valid JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new RequestError(400, 'Request body must be a JSON object.');
  return body as RequestBody;
}
