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
    // Next target: `chatStore.ts` at 53/46/43/59, the weakest file still in the net.
    // After that the leverage is in the wider app, where nothing is pinned yet.
    coverage: {
      provider: 'v8',
      // The whole app, not just the chat surface. Broadening this is what makes the
      // headline number honest: at 28 of 259 source files it read 88.65%, and that
      // was a chat-surface figure rather than an app figure. The real number is
      // 34.72 / 30.5 / 30.87 / 35.53.
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['**/*.test.{ts,tsx}', 'src/test/**', '**/*.d.ts'],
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
        'src/components/panels/chat/**': { statements: 93, branches: 84, functions: 92, lines: 93 },
        // The stores and services behind them. `chatStore` is the weakest file in
        // the app that is still in the net (53/46/43/59) and is the obvious next
        // target; pinning it separately keeps it visible instead of letting it hide
        // inside a merged average.
        'src/stores/chatStore.ts': { statements: 53, branches: 46, functions: 43, lines: 59 },
        'src/stores/groupChatStore.ts': { statements: 78, branches: 66, functions: 79, lines: 85 },
        'src/lib/services/chatService.ts': { statements: 100, branches: 93, functions: 100, lines: 100 },
        'src/lib/services/groupChatService.ts': { statements: 100, branches: 87, functions: 100, lines: 100 },
        // Everything else: a baseline, so it can only go up from here.
        statements: 34,
        branches: 30,
        functions: 30,
        lines: 35,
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
