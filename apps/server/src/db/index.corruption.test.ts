import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * Characterization tests for a **corrupt** store file.
 *
 * Today `loadDatabase()` catches the parse error, logs it, and returns an empty
 * database — so a truncated/unparseable `lofiaistudio.json` silently resets the
 * whole workspace, and the first subsequent mutation overwrites the file with
 * that empty state. Both are data-loss bugs.
 *
 * Step 5 (SQLite + Drizzle) must flip the first assertion below into a **hard
 * error** that surfaces to the user and preserves a backup. This file exists so
 * that change is deliberate and visible rather than accidental.
 */

const configDir = mkdtempSync(join(tmpdir(), 'lofiai-db-corrupt-'));
const dbPath = join(configDir, 'lofiaistudio.json');
const CORRUPT = '{ "agents": [ this is not valid json';

writeFileSync(dbPath, CORRUPT, 'utf-8');
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

const { dbOperations } = await import('./index.js');

describe('db/index with a corrupt store file', () => {
  afterAll(() => {
    rmSync(configDir, { recursive: true, force: true });
  });

  it('silently starts from an empty database when the file cannot be parsed', () => {
    expect(dbOperations.getCollection('agents')).toEqual([]);
    expect(dbOperations.getCollection('skills')).toEqual([]);
    expect(dbOperations.getSetting('app')).toBeUndefined();
  });

  it('leaves the corrupt file untouched until the first write', () => {
    expect(readFileSync(dbPath, 'utf-8')).toBe(CORRUPT);
  });

  it('then overwrites the unreadable file on the next mutation (the data-loss path)', () => {
    dbOperations.setSetting('probe', true);

    const onDisk = readFileSync(dbPath, 'utf-8');
    expect(onDisk).not.toContain('this is not valid json');
    expect((JSON.parse(onDisk) as { settings: Record<string, unknown> }).settings.probe).toBe(true);
  });
});
