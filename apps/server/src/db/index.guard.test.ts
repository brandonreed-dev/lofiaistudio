import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The store's test-run guard.
 *
 * The Vitest setup file normally pins a temp directory, so this path is a backstop rather than the
 * common case. Clearing every override makes the default location resolve, and importing the store
 * under `VITEST` must refuse it before any file is opened.
 */
describe('db/index test-run guard', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('refuses to open the default store under the test runner', async () => {
    vi.stubEnv('LOFIAISTUDIO_CONFIG_DIR', '');
    vi.stubEnv('LOFIAISTUDIO_DATA_DIR', '');
    vi.stubEnv('LOFIAISTUDIO_DB_DIR', '');
    vi.resetModules();

    await expect(import('./index.js')).rejects.toThrow(/Refusing to open the default Studio store/);
  });
});
