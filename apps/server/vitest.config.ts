import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    environment: 'node',
    // Rate limiting is off for the suite: hundreds of requests arrive from one
    // address, and tripping a limiter would make unrelated tests fail. It is an
    // environment flag rather than a hard-coded test check so `rateLimit.test.ts`
    // can clear it and exercise the real limiter.
    env: { LOFIAISTUDIO_DISABLE_RATE_LIMIT: '1' },
    // Regression ratchet at the measured baseline (69.5% statements / 59.8%
    // branches / 71.2% functions / 71.4% lines) — see the note in
    // `apps/web/vite.config.ts` for why these are floors rather than targets.
    //
    // The files below are the ones that have actually been worked, pinned
    // individually so their gains cannot be averaged away by the rest of the tree.
    // `src/agentTools/**` is now 93.2% overall; the remaining gap there is
    // `managementTools.ts`'s less-used handlers.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.spec.ts', 'src/integration/**'],
      thresholds: {
        'src/adapters/comfyui.ts': { statements: 65, branches: 55, functions: 73, lines: 65 },
        'src/agentTools/managementTools.ts': { statements: 80, branches: 64, functions: 83, lines: 83 },
        'src/agentTools/projectTools.ts': { statements: 99, branches: 81, functions: 100, lines: 100 },
        'src/agentTools/runner.ts': { statements: 95, branches: 85, functions: 91, lines: 96 },
        'src/agentTools/skillTools.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/agentTools/utils.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/agentTools/workflowTools.ts': { statements: 100, branches: 86, functions: 100, lines: 100 },
        'src/services/modelDownloadManager.ts': { statements: 49, branches: 50, functions: 64, lines: 48 },
        statements: 69,
        branches: 59,
        functions: 71,
        lines: 71,
      },
    },
  },
});
