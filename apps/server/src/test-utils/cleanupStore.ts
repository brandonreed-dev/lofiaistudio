import { rmSync } from 'fs';

/**
 * Tear down an isolated store directory at the end of a test file.
 *
 * The SQLite connection must be closed first: with WAL enabled the database keeps
 * its `-wal`/`-shm` sidecars open, and Windows refuses to delete a directory
 * containing an open handle — so the `rmSync(configDir, …)` that every
 * isolated-store test used to do failed with EPERM once the store moved from a
 * JSON file to SQLite.
 *
 * The import is lazy and failure-tolerant: a file may never have opened the
 * store, or may have made it fail to open on purpose (see
 * `db/index.corruption.test.ts`).
 */
export async function cleanupIsolatedStore(dir: string): Promise<void> {
  try {
    const store = await import('../db/index.js');
    store.closeDatabase();
  } catch {
    // The store was never opened, or it failed to open on purpose.
  }
  rmSync(dir, { recursive: true, force: true });
}
