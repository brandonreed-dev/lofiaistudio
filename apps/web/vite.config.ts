import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  // The launcher's transport token is inlined for the browser here. Electron sets
  // `window.__LOFI_TRANSPORT_TOKEN__` at runtime instead; `lib/transportToken.ts`
  // prefers that when present. Empty when unset (a bare `npm run dev:web` against a
  // server started by hand), which simply means no token is sent.
  define: {
    __LOFI_TRANSPORT_TOKEN__: JSON.stringify(process.env.LOFIAISTUDIO_LAUNCH_TOKEN ?? ''),
  },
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
    // Chat regression net thresholds. Requires `@vitest/coverage-v8`:
    //   npm i -D @vitest/coverage-v8
    // then run with `npm run test:coverage` to enforce them.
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
        statements: 70,
        branches: 60,
        functions: 70,
        lines: 70,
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