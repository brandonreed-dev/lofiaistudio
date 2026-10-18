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
    // Regression ratchet at the measured baseline (85.2% statements / 75.1%
    // branches / 86.0% functions / 86.6% lines) — see the note in
    // `apps/web/vite.config.ts` for why these are floors rather than targets.
    //
    // The files below are the ones that have actually been worked, pinned
    // individually so their gains cannot be averaged away by the rest of the tree.
    // `src/agentTools/**` is now 98.75% overall.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.spec.ts', 'src/integration/**'],
      thresholds: {
        'src/adapters/comfyui.ts': { statements: 94, branches: 86, functions: 100, lines: 95 },
        'src/adapters/ollama.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/agentTools/managementTools.ts': { statements: 100, branches: 91, functions: 100, lines: 100 },
        'src/agentTools/projectTools.ts': { statements: 99, branches: 81, functions: 100, lines: 100 },
        'src/agentTools/runner.ts': { statements: 95, branches: 85, functions: 91, lines: 96 },
        'src/agentTools/skillTools.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/agentTools/utils.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/agentTools/workflowTools.ts': { statements: 100, branches: 86, functions: 100, lines: 100 },
        'src/costEstimates.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/routes/api/activity.ts': { statements: 100, branches: 88, functions: 100, lines: 100 },
        // The four remaining statements are `model.type` re-checks the resolvers already
        // make, so they are unreachable rather than untested.
        'src/routes/api/audio.ts': { statements: 94, branches: 93, functions: 100, lines: 96 },
        'src/routes/api/authMiddleware.ts': { statements: 100, branches: 90, functions: 100, lines: 100 },
        'src/routes/api/cloudProviders.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // 208-209 is a guard for `update` returning nothing after the lookup found the
        // row -- a race that cannot be staged through the API.
        'src/routes/api/chat.ts': { statements: 98, branches: 93, functions: 100, lines: 98 },
        'src/routes/api/comfyWorkflowRoutes.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/routes/api/dashboard.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/routes/api/image.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/routes/api/inbox.ts': { statements: 100, branches: 94, functions: 100, lines: 100 },
        'src/routes/api/model3d.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/routes/api/models.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // Branches are lower here than elsewhere: the router has eight identical
        // `catch` blocks, and their `instanceof Error` false-branch is proven once
        // rather than eight times.
        'src/routes/api/organizations.ts': { statements: 100, branches: 76, functions: 100, lines: 100 },
        'src/routes/api/projects.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/routes/api/skills.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // Same shape as `organizations.ts`: five structurally identical `catch` blocks
        // whose `instanceof Error` false-branch is proven once rather than five times.
        'src/routes/api/storage.ts': { statements: 100, branches: 88, functions: 100, lines: 100 },
        'src/routes/api/taskSchedules.ts': { statements: 100, branches: 94, functions: 100, lines: 100 },
        // The board-card validator: every branch is a card the board could not place,
        // so it is held at full coverage.
        'src/routes/api/tasks.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // The calendar-event validator: every branch is a rejection path the panel
        // depends on, so it is held at full coverage.
        'src/routes/api/calendar.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/routes/api/webhooks.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // Statements below 100 on purpose: two defensive guards are unreachable (a node
        // id that came from the same node set, and a falsy selector the call site already
        // rejects). See the note in the test file.
        'src/routes/api/workflowRunner.ts': { statements: 99, branches: 82, functions: 93, lines: 100 },
        'src/routes/api/workflows.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // The shared CRUD implementation behind eight collections. Pinned on its own
        // because a regression here is a regression in all of them.
        'src/routes/api/context.ts': { statements: 94, branches: 82, functions: 100, lines: 100 },
        'src/services/modelDownloadManager.ts': { statements: 82, branches: 72, functions: 85, lines: 82 },
        statements: 71,
        branches: 61,
        functions: 72,
        lines: 73,
      },
    },
  },
});
