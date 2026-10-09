import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import { DATABASE_FILE_NAME } from '../services/paths.js';

/**
 * A store file that cannot be opened must be a **hard error**.
 *
 * The JSON store caught the parse failure, logged it, and carried on with an
 * empty database — and the next write then overwrote the unreadable file. That
 * turned a recoverable problem into silent data loss, so the SQLite store
 * refuses to start and leaves the file exactly as it found it.
 */

const configDir = mkdtempSync(join(tmpdir(), 'lofiai-db-corrupt-'));
const storePath = join(configDir, DATABASE_FILE_NAME);
const CORRUPT = 'this is definitely not a sqlite database';

writeFileSync(storePath, CORRUPT, 'utf-8');
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

describe('db/index with a corrupt store file', () => {
  afterAll(() => {
    rmSync(configDir, { recursive: true, force: true });
  });

  it('refuses to open instead of silently starting from an empty store', async () => {
    await expect(import('./index.js')).rejects.toThrow(/Could not open the Studio store/);
  });

  it('leaves the unreadable file untouched (nothing is overwritten)', () => {
    expect(readFileSync(storePath, 'utf-8')).toBe(CORRUPT);
  });
});
