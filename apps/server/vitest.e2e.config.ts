import { configDefaults, defineConfig } from 'vitest/config';

/**
 * The opt-in end-to-end smoke.
 *
 * Separate from `vitest.config.ts` on purpose: the smoke boots the **real** app (Express, the
 * WebSocket router, SQLite in a temp directory) and drives it over a real socket, which is slower and
 * noisier than a unit suite. The default `npm test` never touches it — the checklist asks for a gate
 * that proves the whole path still works, not for one that slows every edit.
 *
 * Run with `npm run test:e2e` (or `npm test -w @lofiaistudio/server` for the unit net).
 */
export default defineConfig({
  test: {
    include: ['src/e2e/**/*.e2e.test.ts'],
    // The unit config's include would otherwise pick the smoke up too — it matches `*.test.ts`.
    exclude: [...configDefaults.exclude],
    environment: 'node',
    // Booting the app opens a database, attaches a WebSocket server and waits on real sockets.
    hookTimeout: 60_000,
    testTimeout: 60_000,
    // Rate limiting is off for the same reason the unit suite turns it off: the steps arrive from one
    // address in a few seconds, and tripping the limiter would fail a run that is working correctly.
    env: { LOFIAISTUDIO_DISABLE_RATE_LIMIT: '1' },
  },
});
