import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  test: {
        globals: true,
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    include: [
      'apps/**/*.{test,spec}.{ts,tsx}',
      'apps/**/src/**/*.{test,spec}.{ts,tsx}',
      'packages/**/*.{test,spec}.ts'
    ],
        exclude: [
      '**/dist/**',
      '**/node_modules/**',
      // Playwright E2E smoke tests live under src/test/smoke and use the
      // @playwright/test runner, not vitest. Exclude them so `npm test`
      // stays green; run these separately with Playwright.
      '**/test/smoke/**',
    ],
    coverage: {
      reporter: ['text', 'json', 'html'],
      exclude: ['node_modules/', 'apps/**/test/**'],
    },
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'apps/web/src'),
      '@lofiaistudio/shared': resolve(__dirname, 'packages/shared/src/index.ts'),
    },
  },
});
