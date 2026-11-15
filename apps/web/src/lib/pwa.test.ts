import { describe, expect, it } from 'vitest';
import { serviceWorkerAllowed } from './pwa';

/**
 * The install rule.
 *
 * A worker registered in dev sits between Vite's HMR socket and the page — the classic
 * phantom-bug afternoon — so `production only` is the part worth pinning. The rest of
 * `registerServiceWorker` is deliberately a side effect on `window`, exercised where it can be:
 * the packaged smoke.
 */
describe('serviceWorkerAllowed', () => {
  it('registers in production, where the shell is a real build', () => {
    expect(serviceWorkerAllowed({ prod: true, hasServiceWorker: true })).toBe(true);
  });

  it('never registers in development', () => {
    expect(serviceWorkerAllowed({ prod: false, hasServiceWorker: true })).toBe(false);
  });

  it('stays out of the way in a browser without service workers', () => {
    expect(serviceWorkerAllowed({ prod: true, hasServiceWorker: false })).toBe(false);
  });
});
