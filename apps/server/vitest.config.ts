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
    // Regression ratchet at the measured baseline (65.9% statements / 56.7%
    // branches / 68.1% functions / 67.7% lines) — see the note in
    // `apps/web/vite.config.ts` for why these are floors rather than targets.
    //
    // The four files below are the ones that have actually been worked, pinned
    // individually so their gains cannot be averaged away by the rest of the tree.
    // What is still bare around them: `agentTools/projectTools.ts` (0%),
    // `agentTools/runner.ts` (0.8%), `agentTools/workflowTools.ts` (4.7%), and the
    // Wan image-to-video template plus the two transfer loops in
    // `modelDownloadManager.ts`.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.spec.ts', 'src/integration/**'],
      thresholds: {
        'src/adapters/comfyui.ts': { statements: 65, branches: 55, functions: 73, lines: 65 },
        'src/agentTools/managementTools.ts': { statements: 80, branches: 64, functions: 83, lines: 83 },
        'src/agentTools/skillTools.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/agentTools/utils.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/services/modelDownloadManager.ts': { statements: 49, branches: 50, functions: 64, lines: 48 },
        statements: 65,
        branches: 56,
        functions: 68,
        lines: 67,
      },
    },
  },
});
