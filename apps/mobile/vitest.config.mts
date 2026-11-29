import { defineConfig } from 'vitest/config';

/**
 * The Capacitor shell's configuration, as data.
 *
 * There is no DOM and no native runtime in this workspace: the testable part is the table
 * that decides the app id, the bundled web directory, the two WebView schemes and the
 * native plugin defaults. `capacitor.config.ts` is a one-line wrapper so the CLI and the
 * test read the same object.
 *
 * The 100% floor is deliberate: this table is the app's identity on a store listing, and a
 * silent change to `appId` or `webDir` is not something a build error would catch.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
      thresholds: {
        statements: 100,
        branches: 100,
        functions: 100,
        lines: 100,
      },
    },
  },
});
