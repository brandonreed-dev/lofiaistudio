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
    // Regression ratchet at the measured baseline (63.9% statements / 54.3%
    // branches / 65.1% functions / 65.6% lines) — see the note in
    // `apps/web/vite.config.ts` for why these are floors rather than targets.
    //
    // `src/agentTools/**` is the part that has actually been worked: it was 4.8%
    // and is now 37.6%, with `managementTools.ts` at 80.9 and `skillTools.ts` and
    // `utils.ts` at 100. Those three are pinned individually so the gain cannot be
    // averaged away by the rest of the directory, which is still bare:
    // `projectTools.ts` (0%), `runner.ts` (0.8%) and `workflowTools.ts` (4.7%).
    //
    // `modelDownloadManager.ts` was the largest single gap in the server and is now
    // pinned too, at 49%. What is left there is the two transfer loops
    // (`runHttpDownload`, `runOllamaPull`) and the partial-file cleanup they call.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.spec.ts', 'src/integration/**'],
      thresholds: {
        'src/agentTools/managementTools.ts': { statements: 80, branches: 64, functions: 83, lines: 83 },
        'src/agentTools/skillTools.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/agentTools/utils.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/services/modelDownloadManager.ts': { statements: 49, branches: 50, functions: 64, lines: 48 },
        statements: 63,
        branches: 54,
        functions: 65,
        lines: 65,
      },
    },
  },
});
