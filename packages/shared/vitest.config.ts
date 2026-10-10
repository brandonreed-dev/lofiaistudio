import { defineConfig } from 'vitest/config';

// The shared package owns its own test config so it runs the same way whether
// it is invoked from this workspace or from the monorepo root (`npm test`
// aggregates the workspace configs as vitest projects).
export default defineConfig({
  test: {
    include: ['src/**/*.{test,spec}.ts'],
    environment: 'node',
    // Regression ratchet at the measured baseline (38.3% statements / 26.9%
    // branches / 46.4% functions / 40.2% lines) — see the note in
    // `apps/web/vite.config.ts` for why these are floors rather than targets.
    // The shared package is deliberately broad (`src/**`), so this number is low:
    // `converters.ts`, `seed.ts`, `schemas/` and `skillHttp.ts` carry no tests.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.spec.ts'],
      thresholds: {
        statements: 38,
        branches: 26,
        functions: 46,
        lines: 40,
      },
    },
  },
});
