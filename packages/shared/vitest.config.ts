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
        // Phase 2 (v0.2.0): the five modules that were below 80 % were mostly **moved**
        // modules whose tests stayed behind — `modelMetadata` (0 %) and `workflowFormat`
        // (7.1 %) had left their panels, and `responseConverters` (39.5 %), `emailThreadParser`
        // (66.1 %) and `authPolicy` (78.6 %) had only their happy paths. Each is pinned on its
        // own now, so a regression cannot hide inside a better-covered neighbour.
        'src/modelMetadata.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/authPolicy.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/workflowFormat.ts': { statements: 100, branches: 95, functions: 100, lines: 100 },
        'src/responseConverters.ts': { statements: 100, branches: 83, functions: 100, lines: 100 },
        // Branches are 68 by construction: `extractOutlookMeta`'s from-only and sent-only arms
        // are unreachable (its only caller matches a pattern requiring both headers), and the
        // attribution `meta` it computes is discarded by the turns. Both are named in
        // `emailThreadParser.test.ts` rather than excluded.
        'src/emailThreadParser.ts': { statements: 93, branches: 68, functions: 88, lines: 96 },
        // The Craft catalogue: 17 third-party apps and one exact argv test each. Pinned on its own
        // because a regression here is a spawn the CLI refuses — which surfaces as an empty tool
        // list, not an error, so the app-wide figure would never show it. Measured 100 / 92.1 /
        // 100 / 100; the uncovered branches are `?? 0` fallbacks on flags every row sets.
        'src/craftApps.ts': { statements: 100, branches: 92, functions: 100, lines: 100 },
        // Measured figure, up from 84 / 68 / 81 / 87 before Phase 2. `types.ts` and
        // `src/types/**` are type-only and stay in the denominator by the rule in
        // `docs/refactor/09-test-coverage-plan.md`.
        statements: 97,
        branches: 86,
        functions: 98,
        lines: 98,
      },
    },
  },
});
