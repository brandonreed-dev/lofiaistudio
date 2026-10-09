/**
 * API-boundary validation schemas.
 *
 * Shared so the server validates against the same definitions the client can
 * rely on, and so a request shape lives next to the types it mirrors.
 */
export * from './common.js';
export * from './entities.js';
export * from './generation.js';

import type { z } from 'zod';

/**
 * Flatten a Zod error into a single readable message.
 *
 * `fail()` returns one `error` string, so issues are joined as
 * `field: message` pairs — enough for a client to act on without a second
 * error format to keep in sync.
 */
export function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.join('.');
      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join('; ');
}
