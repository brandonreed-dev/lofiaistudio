import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Give every test file its own store before its first import.
 *
 * A suite that sets `LOFIAISTUDIO_CONFIG_DIR` in its own body is already too late for a **static**
 * import: ES module imports are evaluated first, so a database-backed module (the repositories,
 * `agentRunRecorder`, the WebSocket router) opens the default store while the assignment waits its
 * turn. That is how test agent runs, activity rows and stuck `running` rows ended up in the real
 * Studio store.
 *
 * Vitest runs setup files **before** the test module is imported, which is the only ordering that
 * closes the hole for every suite at once. Tests that need a specific directory still override the
 * variable (preferably before a dynamic import); this is the safe default, not a replacement.
 *
 * `LOFIAISTUDIO_CONFIG_DIR` is the master override and pins both the media root and the database
 * directory, so one variable is enough. The directory is intentionally left behind: the SQLite
 * handle is still open at teardown, and Windows cannot delete a directory with an open `-wal` file.
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofiaistudio-test-'));

process.env['LOFIAISTUDIO_CONFIG_DIR'] = configDir;
