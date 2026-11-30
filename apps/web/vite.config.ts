import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@lofiaistudio/shared': path.resolve(__dirname, '../../packages/shared/src'),
    },
  },
  test: {
    environment: 'jsdom',
    // Heavy panel suites (axe + MSW + user-event) legitimately need more than
    // Vitest's 5 s default on a shared CI runner, especially with V8 coverage
    // instrumentation: the same file that passes in under a second alone can
    // exceed 5 s while the rest of the suite competes for the runner's cores.
    // Two workers keep a 2–4 core runner from oversubscribing; the timeout is a
    // ceiling for a slow test, not a target.
    testTimeout: 20_000,
    hookTimeout: 20_000,
    maxWorkers: process.env.CI ? 2 : undefined,
    // Playwright smoke tests live under src/test/smoke and are run separately.
    exclude: ['**/node_modules/**', '**/dist/**', '**/smoke/**'],
    // Register Testing Library's unmount-on-afterEach cleanup (see
    // src/test/setup.ts — without it, rendered DOM leaks across tests and
    // getByText starts matching duplicates from previous tests).
    setupFiles: ['./src/test/setup.ts'],
    // App-wide regression net. Run with `npm run test:coverage`.
    //
    // These thresholds are a *ratchet at the measured baseline*, not an aspiration.
    // When `@vitest/coverage-v8` was finally installed the numbers had been written
    // before the provider existed and were never met, so `test:coverage` failed on
    // every run. Setting them to the baseline made the gate real.
    //
    // The net began as the chat surface alone, which is why the chat globs below
    // carry far tighter numbers than the global ones. Six batches took that surface
    // from 0% to full:
    //
    //   1. VoiceOutput, ChatFolderManager, TextTemplateSaveDialog, AgentPicker,
    //      RoomModeToggle                          0% -> 100%
    //   2. CreateRoomDialog, RoomSettingsDialog, TextTemplatesTab (finishing the
    //      whole parts/groupChat directory)        0% -> 100/95/100/100
    //   3. TextPanel, TextHistoryTab               0% -> 100/93/100/100, 96/92/88/96
    //   4. TextParamsPanel                         0% -> 98/88/99/99
    //   5. GroupChatPanel                          0% -> 94/83/92/96
    //   6. ChatMessage, VoiceInput, chatService    32/22/39% -> 100, 98, 100
    //      (and ChatInput 34% -> 87/84/78/89)
    //
    // The 88.65% headline that produced was a chat-surface figure, not an app
    // figure: it covered 28 of 259 source files and 47 test files sat outside it
    // entirely. The net is now all of `src/`, so the app-wide number is
    // 34.62/30.47/30.76/35.43 and the chat numbers are held as glob thresholds
    // rather than being averaged into it.
    //
    // Next target: the wider app, where nothing is pinned yet. Both chat stores are
    // now fully covered, so the leverage has moved outside the chat surface.
    coverage: {
      provider: 'v8',
      // The whole app, not just the chat surface. Broadening this is what makes the
      // headline number honest: at 28 of 259 source files it read 88.65%, and that
      // was a chat-surface figure rather than an app figure. The real number is
      // 34.72 / 30.5 / 30.87 / 35.53.
      include: ['src/**/*.{ts,tsx}'],
      // `src/app.tsx` is the Vite entry point: it imports the stylesheets and calls
      // `ReactDOM.createRoot(...).render(...)` at module scope. Covering it would mean asserting
      // against a mocked ReactDOM — a test of the mock, not of the app — so it is excluded for the
      // same reason the server workspace excludes its `src/index.ts`. Everything it renders (the
      // router, the query provider, the transport interceptor) is covered through its own modules.
      // `src/mobile/entry.tsx` is the Capacitor entry point for exactly the same reason: it awaits
      // the shell bootstrap and calls createRoot at module scope. `StudioApp`, which is what both
      // entries render, has its own test.
      exclude: ['**/*.test.{ts,tsx}', 'src/test/**', '**/*.d.ts', 'src/app.tsx', 'src/mobile/entry.tsx'],
      // Glob thresholds are additional gates on top of the global one: vitest
      // applies the most specific match, and the global numbers still cover the
      // whole app. That means broadening the net does not have to trade the tight
      // chat ratchet away for one weak app-wide number -- both are enforced.
      //
      // Every value is the floor of the measured figure, so the gate fails on a
      // regression and passes on the current state.
      thresholds: {
        // Chat components: the coverage track's result, held per directory rather
        // than as one aggregate, so a regression in either half fails on its own.
        'src/components/chat/**': { statements: 93, branches: 90, functions: 89, lines: 94 },
        // The panel glob includes `hooks/`, `parts/` and `parts/channels`, so its
        // function figure runs a little below the directory row's 92.62: the
        // current tree measures 90.74 functions across the glob, which is the floor.
        'src/components/panels/chat/**': { statements: 93, branches: 84, functions: 90, lines: 93 },
        // The stores and services behind them. Both stores are now fully covered,
        // so their thresholds are "keep it there" rather than targets.
        'src/stores/chatStore.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/stores/groupChatStore.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        'src/lib/services/chatService.ts': { statements: 100, branches: 93, functions: 100, lines: 100 },
        'src/lib/services/groupChatService.ts': { statements: 100, branches: 87, functions: 100, lines: 100 },
        // The Socials panel, held at its measured baseline rather than folded into the global
        // figure: the feature shipped in four phases (accounts, publishing, feed, analytics), so a
        // regression in any one of them fails here on its own. The glob covers the subfolders too —
        // measured 77.58 / 72.02 / 77.86 / 77.81, with the drag in `hooks/` (60.68 / 42.35 / 76.66 /
        // 59.54), which three hooks exercise only through the panel test.
        'src/components/panels/socials/**': { statements: 77, branches: 72, functions: 77, lines: 77 },
        // The assistant dock, held at its measured baseline rather than folded into the global figure:
        // the sprint added it in one go, so pinning it here means a later phase cannot quietly drop the
        // context strip, the Channels tab or the session wiring out of the net. These are the **glob's**
        // own measurements (statements 83.9 / branches 80.4 / functions 81.4 / lines 82.5), which read
        // lower than the folder row in the table because the row groups subfolders differently.
        'src/components/assistant/**': { statements: 82, branches: 80, functions: 81, lines: 82 },
        // The Projects canvas and its parts, held at the measured baseline: the sprint shipped the status
        // read, the run bar, the inspector's live fields and the node process panel in one phase, so a
        // later change cannot quietly drop any of them out of the net. These are the **glob's** own
        // measurements (66.95 / 49.31 / 63.91 / 65.98), which read lower than the folder row in the table
        // because the row groups the subfolders differently — the drag is `projectNodeCard.tsx`, which
        // only renders inside ReactFlow and is therefore exercised through the canvas, not directly.
        'src/components/panels/projects/**': { statements: 66, branches: 49, functions: 63, lines: 65 },
        // The one scope store: fully covered, so this is "keep it there".
        'src/stores/projectScopeStore.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // Everything else: the measured app-wide figure. It was pinned at 35/31/32/36 when
        // the suite covered far less, then at 72/64/70/72 (the figure a partial net read). Phase 6
        // closed every file that was at 0 %, the Socials work took it to 78.73 / 69.47 / 75.98 / 78.89,
        // and the projects sprint's phases 3–6 (panel wiring, observability, the canvas) measured
        // 79.27 / 70.08 / 76.54 / 79.41 — a ratchet, not a target: the gate fails on a regression and
        // passes on the current state.
        statements: 79,
        branches: 70,
        functions: 76,
        lines: 79,
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:3001',
        ws: true,
      },
    },
  },
});
