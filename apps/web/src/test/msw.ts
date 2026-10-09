import { afterAll, afterEach, beforeAll } from 'vitest';
import { http, HttpResponse, type RequestHandler } from 'msw';
import { setupServer } from 'msw/node';

/**
 * MSW is the one way these tests fake the wire.
 *
 * Three styles used to coexist: real `Response` objects handed to a stubbed `fetch`;
 * hand-rolled duck-typed objects (`{ ok, status, json }`) that were not `Response`s at
 * all, so they never exercised the client's real parsing; and assertions on
 * `fetch.mock.calls` to infer what a server would have seen. Handlers state the contract
 * instead — method, path, request — and the client runs its real code path.
 *
 * Files that want the wire mocked call {@link installMsw} at the top level; tests
 * override a handler for one case with `server.use(...)`.
 */

/** The success envelope every `/api` route returns (`lib/api.ts` unwraps it). */
export function apiOk<T>(data: T, status = 200) {
  return HttpResponse.json({ success: true, data }, { status });
}

/** The failure envelope, which `api()` turns into an `ApiError`. */
export function apiFail(error: string, status = 500) {
  return HttpResponse.json({ success: false, error }, { status });
}

export const server = setupServer();

/**
 * Wire the MSW lifecycle into a test file.
 *
 * Unhandled requests are an error rather than a passthrough: a test that forgets a
 * handler should fail loudly instead of reaching the network — or a dev server — and
 * passing for the wrong reason.
 */
export function installMsw(...handlers: RequestHandler[]) {
  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
    server.use(...handlers);
  });

  afterEach(() => {
    // Drop per-test overrides, then restore the file's own handlers.
    server.resetHandlers();
    server.use(...handlers);
  });

  afterAll(() => {
    server.close();
  });
}

export { http, HttpResponse };
