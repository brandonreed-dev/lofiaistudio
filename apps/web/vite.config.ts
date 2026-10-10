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
    // Chat regression net. Run with `npm run test:coverage`.
    //
    // These thresholds are a *ratchet at the measured baseline*, not an aspiration.
    // When `@vitest/coverage-v8` was finally installed the chat surface measured
    // 38.7% statements / 31.4% branches / 30.8% functions / 40.6% lines. The
    // original 70/60/70/70 numbers were written before the provider existed and
    // were never met, so `test:coverage` failed on every run.
    //
    // Setting them to the baseline makes the gate real: it passes now, and any
    // regression below it fails. 70/60/70/70 is still the goal.
    //
    // Batch 1 of the coverage track took VoiceOutput.tsx, ChatFolderManager.tsx,
    // TextTemplateSaveDialog.tsx, AgentPicker.tsx and RoomModeToggle.tsx from 0%
    // to 100%. Batch 2 finished the group-chat dialogs (CreateRoomDialog.tsx,
    // RoomSettingsDialog.tsx) and TextTemplatesTab.tsx, taking that whole
    // directory to 100/95/100/100. Batch 3 added TextPanel.tsx (100/93/100/100)
    // and TextHistoryTab.tsx (96/92/88/96), lifting the surface to
    // 60.56/49.8/53.57/62.51 (floored below).
    // The remaining gap is still dominated by whole files with no tests:
    // GroupChatPanel.tsx and TextParamsPanel.tsx are at 0% (plus the barrel
    // index.ts and the types-only types.ts, which are not worth chasing), and
    // ChatInput.tsx (34%), ChatMessage.tsx (33%), VoiceInput.tsx (24%),
    // chatService.ts (42%) and chatStore.ts (59%) are partial.
    // Raise these as those tests land.
    coverage: {
      provider: 'v8',
      include: [
        'src/components/chat/**/*.{ts,tsx}',
        'src/components/panels/chat/**/*.{ts,tsx}',
        'src/stores/chatStore.ts',
        'src/stores/groupChatStore.ts',
        'src/lib/services/chatService.ts',
        'src/lib/services/groupChatService.ts',
      ],
      thresholds: {
        statements: 60,
        branches: 49,
        functions: 53,
        lines: 62,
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
