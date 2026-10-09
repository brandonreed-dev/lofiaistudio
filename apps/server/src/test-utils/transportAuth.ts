import type { Express } from 'express';
import request from 'supertest';
import type supertest from 'supertest';

/**
 * The launcher's transport token, for tests that drive the API.
 *
 * Every `/api` request and `/ws` upgrade must present it (see
 * `services/transportSecurity.ts`), so integration tests have to send one. There is
 * deliberately **no test-only bypass**: the guard is the point of Step 6, and a
 * bypass would leave it untested.
 *
 * The token is written to the environment at import time while `transportSecurity`
 * reads it per request, so a test file cannot get the ordering wrong — an earlier
 * ESM-hoisting bug in this repo was exactly that class of mistake.
 */
export const TEST_LAUNCH_TOKEN = 'test-launch-token';

process.env.LOFIAISTUDIO_LAUNCH_TOKEN = TEST_LAUNCH_TOKEN;

/** Header bag for the few tests that build a request by hand. */
export const transportHeaders = { 'X-LoFi-Studio-Token': TEST_LAUNCH_TOKEN };

/** The verbs the suite uses, each returning a request that already carries the token. */
export interface TransportRequest {
  get: (url: string) => supertest.Test;
  post: (url: string) => supertest.Test;
  put: (url: string) => supertest.Test;
  delete: (url: string) => supertest.Test;
}

/**
 * `supertest(app)` with the launch token attached to every request.
 *
 * The header cannot be set on the object `request(app)` returns — in this supertest
 * build only the verb methods live there and `set()` is on the request a verb
 * returns — so the token is attached at that point. Call sites are unchanged:
 * `apiRequest(app).get('/api/settings')`.
 */
export function apiRequest(app: Express): TransportRequest {
  const test = request(app);
  return {
    get: (url) => test.get(url).set(transportHeaders),
    post: (url) => test.post(url).set(transportHeaders),
    put: (url) => test.put(url).set(transportHeaders),
    delete: (url) => test.delete(url).set(transportHeaders),
  };
}

