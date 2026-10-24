import { defineConfig } from 'vitest/config';

// The shared package owns its own test config so it runs the same way whether
// it is invoked from this workspace or from the monorepo root (`npm test`
// aggregates the workspace configs as vitest projects).
export default defineConfig({
  test: {
    include: ['src/**/*.{test,spec}.ts'],
    environment: 'node',
    // Regression ratchet at the measured baseline (79.8% statements / 60.7%
    // branches / 73.9% functions / 82.6% lines) — see the note in
    // `apps/web/vite.config.ts` for why these are floors rather than targets.
    //
    // This was 38.3 / 26.9 / 46.4 / 40.2 until the four untested files were
    // covered: `converters.ts` (380 lines of ComfyUI/n8n import logic, at 0%),
    // `skillHttp.ts`, `defined.ts` and `seed.ts`. `converters.ts` is two thirds of
    // the package, so it and `schemas/` are pinned separately rather than being
    // averaged into the global number.
    //
    // What is left uncovered is deliberate: `types/**` is type-only (no runtime
    // code), `skillHttp.ts` line 38 is an unreachable guard, and the `index.ts`
    // barrels are re-export shims.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.spec.ts'],
      thresholds: {
        'src/converters.ts': { statements: 97, branches: 85, functions: 100, lines: 100 },
        'src/schemas/**': { statements: 100, branches: 75, functions: 100, lines: 100 },
        // The measured figure. It was pinned at 79/60/73/82 before `converters.ts`,
        // `skillHttp.ts`, `defined.ts` and `seed.ts` were covered; the real number is
        // 84.67 / 68.7 / 81.64 / 87.63, with `types/**` (type-only) still in the
        // denominator by the rule `refactor/08` records.
        statements: 84,
        branches: 68,
        functions: 81,
        lines: 87,
      },
    },
  },
});
