import { defineConfig } from 'vitest/config';

// The shared package owns its own test config so it runs the same way whether
// it is invoked from this workspace or from the monorepo root (`npm test`
// aggregates the workspace configs as vitest projects).
export default defineConfig({
  test: {
    include: ['src/**/*.{test,spec}.ts'],
    environment: 'node',
  },
});
