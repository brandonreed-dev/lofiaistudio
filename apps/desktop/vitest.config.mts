import { defineConfig } from 'vitest/config';

/**
 * Unit tests for the Electron shell's *pure* orchestration (token, path and
 * port resolution, the hardened `webPreferences` table, the server launcher).
 *
 * The Electron entry points (`main.ts`, `preload.ts`) import the `electron`
 * package, so they are deliberately excluded from this net — the same reasoning
 * the server workspace applies to its `index.ts` and the web workspace to its
 * `app.tsx`. They are exercised by the opt-in packaged smoke instead.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/main.ts', 'src/preload.ts'],
      // The four pure modules are fully covered (measured 100/100/100/100), so
      // the floor is a "keep it there" ratchet: a new untested module fails here
      // rather than hiding inside a weak aggregate.
      thresholds: {
        statements: 100,
        branches: 100,
        functions: 100,
        lines: 100,
      },
    },
  },
});
