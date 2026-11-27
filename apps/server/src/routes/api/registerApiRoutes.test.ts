import { Router } from 'express';
import { describe, expect, it, vi } from 'vitest';
import type { ApiRouterContext } from './context.js';
import { registerApiRoutes } from './registerApiRoutes.js';

/**
 * The composition root, pinned as a **table**.
 *
 * `registerApiRoutes` is the one place every router is mounted, and a router that is written but
 * never mounted is invisible: its suite passes, its panel 404s, and nothing in between says why.
 * So the assertion is the mount table itself — every prefix the app serves, once each.
 *
 * The context is the minimum this function reads (a router, a registry, a runner and the shared
 * helpers); every router factory is exercised with it, which is also what proves the factories
 * accept what the composition root hands them.
 */
function contextWith(recorder: string[]): ApiRouterContext {
  const router = Router();
  const use = router.use.bind(router);
  // Record the mount table as it is built, then delegate — the behaviour *is* the list of paths.
  router.use = ((path: string, ...rest: never[]) => {
    recorder.push(path);
    return use(path, ...rest);
  }) as never;

  return {
    router,
    adapterRegistry: { getAll: () => [], findModel: async () => undefined, getStatuses: async () => [] } as never,
    cloudAdapterRegistry: { get: () => undefined, list: () => [] } as never,
    now: () => '2026-11-06T00:00:00.000Z',
    respond: (res) => res,
    fail: (res) => res,
    addActivity: vi.fn() as never,
    parseBody: vi.fn() as never,
    createCrudRoutes: vi.fn() as never,
    runWorkflow: vi.fn() as never,
    getTtsModel: vi.fn() as never,
    getVideoModel: vi.fn() as never,
  } as unknown as ApiRouterContext;
}

/** Every prefix the API is composed of. Adding a router means adding a row here. */
const EXPECTED_MOUNTS = [
  '/runtimes',
  '/providers',
  '/models',
  '/text',
  '/responses',
  '/image',
  '/video',
  '/3d',
  '/audio',
  '/agents',
  '/agentRuns',
  '/workflows',
  '/skills',
  '/skillRuns',
  '/skillVersions',
  '/taskSchedules',
  '/tasks',
  '/calendarEvents',
  '/seed',
  '/projects',
  '/integrations',
  // The Craft suite's MCP client host. Every mutation is 503 while `LOFIAISTUDIO_CRAFT` is off; the
  // mount exists either way, so `GET /craft/apps` can report the flag in its body.
  '/craft',
  '/mcp/servers',
  '/webhooks',
  '/activity',
  '/dashboard',
  '/system',
  '/license',
  '/vectors',
  '/workflow-results',
  '/workflow-runs',
  '/inbox',
  '/channels',
  '/social',
  '/settings',
  '/',
];

describe('registerApiRoutes', () => {
  it('mounts every router, once each, at its documented prefix', () => {
    const mounted: string[] = [];
    registerApiRoutes(contextWith(mounted));

    expect(mounted).toEqual(EXPECTED_MOUNTS);
    expect(new Set(mounted).size).toBe(mounted.length);
  });

  it('mounts nothing outside the table', () => {
    const mounted: string[] = [];
    registerApiRoutes(contextWith(mounted));

    const unexpected = mounted.filter((path) => !EXPECTED_MOUNTS.includes(path));
    expect(unexpected).toEqual([]);
  });
});
