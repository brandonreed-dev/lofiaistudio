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
    // regression below it fails.
    //
    // The original 70/60/70/70 target has since been passed on all four
    // metrics — the surface now sits at 79.28/74.4/76.87/80.03. That came from
    // five batches:
    //
    //   1. VoiceOutput, ChatFolderManager, TextTemplateSaveDialog, AgentPicker,
    //      RoomModeToggle                          0% -> 100%
    //   2. CreateRoomDialog, RoomSettingsDialog, TextTemplatesTab (finishing the
    //      whole parts/groupChat directory)        0% -> 100/95/100/100
    //   3. TextPanel, TextHistoryTab               0% -> 100/93/100/100, 96/92/88/96
    //   4. TextParamsPanel                         0% -> 98/88/99/99
    //   5. GroupChatPanel                          0% -> 94/83/92/96
    //
    // Nothing is left at 0% except the barrel index.ts (a re-export shim). What
    // remains is the partial tail: ChatInput.tsx (34%), ChatMessage.tsx (33%),
    // VoiceInput.tsx (24%), chatService.ts (42%), chatStore.ts (59%) and
    // TextChatTab.tsx (77%). Raise these as those tests land.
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
        statements: 79,
        branches: 74,
        functions: 76,
        lines: 80,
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
