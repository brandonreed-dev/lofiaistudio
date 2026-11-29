import { describe, expect, it } from 'vitest';
import { createStudioRouter } from './router';

/**
 * One route table, two histories.
 *
 * The web/PWA is served by the Studio, so browser history is correct. The Capacitor shell
 * has no per-route files, so it uses hash history; the routes themselves must be the same,
 * or the shell would be a second app.
 */
describe('createStudioRouter', () => {
  it('builds the same routes for browser and hash history', () => {
    for (const mode of ['browser', 'hash'] as const) {
      const router = createStudioRouter(mode);
      const root = router.routes.find((route) => route.path === '/');
      const children = root?.children ?? [];

      expect(root).toBeTruthy();
      expect(children.some((route) => route.path === 'dashboard')).toBe(true);
      expect(children.some((route) => route.path === 'agents')).toBe(true);
      expect(router.routes.some((route) => route.path === '/login')).toBe(true);
    }
  });
});
