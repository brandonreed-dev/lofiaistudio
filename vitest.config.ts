import { defineConfig } from 'vitest/config';

/**
 * Monorepo test entry point.
 *
 * Each workspace owns its own test config because they need different
 * environments:
 *
 * - `apps/web` — jsdom, Testing Library teardown (`src/test/setup.ts`), `@` alias
 * - `apps/server` — node environment
 * - `apps/mobile` — node environment; the Capacitor config/data and the generated
 *   Android project assertions
 * - `packages/shared` — node environment, no DOM
 *
 * `npm test` at the root runs each workspace's own script (from that
 * workspace's directory, which is what vite/vitest expect), so the workspaces
 * can also be run individually:
 *
 *   npm test -w @lofiaistudio/web -- src/components/panels/inbox
 *
 * This aggregator exists for editors/tools that look for a root config; it
 * points at the very same per-workspace configs so the two can never drift.
 */
export default defineConfig({
  test: {
    projects: [
      'apps/web/vite.config.ts',
      'apps/server/vitest.config.ts',
      'apps/mobile/vitest.config.mts',
      'packages/shared/vitest.config.ts',
    ],
  },
});
