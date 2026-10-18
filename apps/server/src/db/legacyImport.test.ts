import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { describe, expect, it, vi } from 'vitest';
import { LEGACY_STORE_FILE_NAME, dbPath } from '../services/paths.js';

/**
 * The one-time import of the pre-SQLite JSON store.
 *
 * This is the step that moves a user's real data, so its rules are pinned here:
 * import only into an empty database, never delete the original, and never
 * mistake a corrupt file for an empty one.
 *
 * Each case gets its own config dir and its own module instance (`vi.resetModules`
 * via a fresh dynamic import after the env var is set).
 */
const legacyFixture = {
  agents: [
    { id: 'agent-jayne', name: 'JAYNE', systemPrompt: 'hello' },
    { id: 'agent-second', name: 'Second' },
  ],
  chatMessages: [
    { id: 'm1', sessionId: 's1', content: 'first' },
    { id: 'm2', sessionId: 's1', content: 'second' },
  ],
  workflowVersions: [],
  settings: { app: { theme: 'dark', outputDir: '/tmp/out' } },
  runtimeConnections: { ollama: { connected: true } },
};

describe('legacy JSON import', () => {
  it('imports collections, settings and runtime connections, then archives the file', async () => {
    const configDir = mkdtempSync(join(tmpdir(), 'lofiai-legacy-import-'));
    const legacyPath = join(configDir, LEGACY_STORE_FILE_NAME);
    writeFileSync(legacyPath, JSON.stringify(legacyFixture), 'utf-8');
    process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

    const { dbOperations, closeDatabase } = await import('./index.js');
    try {
      expect(dbOperations.getCollection('agents').map((a) => a.id)).toEqual(['agent-jayne', 'agent-second']);
      // Insertion order is preserved.
      expect(dbOperations.getCollection('chatMessages').map((m) => m.content)).toEqual(['first', 'second']);
      expect(dbOperations.getSetting<{ theme: string }>('app')?.theme).toBe('dark');
      expect(dbOperations.getRuntimeConnection('ollama')).toEqual({ connected: true });
      // The empty collection stays empty rather than being dropped.
      expect(dbOperations.getCollection('workflowVersions')).toEqual([]);

      // The original is archived beside the database, never deleted.
      expect(existsSync(legacyPath)).toBe(false);
      const archived = readdirSync(configDir).filter((name) => name.startsWith(`${LEGACY_STORE_FILE_NAME}.imported-`));
      expect(archived).toHaveLength(1);
      expect(existsSync(dbPath())).toBe(true);
    } finally {
      closeDatabase();
    }
  });

  it('refuses to start when the legacy file is not valid JSON (no silent empty store)', async () => {
    const configDir = mkdtempSync(join(tmpdir(), 'lofiai-legacy-corrupt-'));
    const legacyPath = join(configDir, LEGACY_STORE_FILE_NAME);
    writeFileSync(legacyPath, '{ "agents": [ not json', 'utf-8');
    process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

    // Force a fresh evaluation: the previous test already loaded the module.
    vi.resetModules();
    await expect(import('./index.js')).rejects.toThrow(/not valid JSON/);
    // Left in place so the user can repair it.
    expect(existsSync(legacyPath)).toBe(true);
  });

  it('files an old `tasks` array under `taskSchedules`, not the board collection', async () => {
    const configDir = mkdtempSync(join(tmpdir(), 'lofiai-legacy-alias-'));
    const legacyPath = join(configDir, LEGACY_STORE_FILE_NAME);
    // A JSON store written before the collection was renamed: its `tasks` entries are
    // cron schedules, and the import runs *after* migrations, so the rename migration
    // cannot reach them.
    writeFileSync(
      legacyPath,
      JSON.stringify({
        tasks: [{ id: 't-legacy', name: 'Nightly', cron: '0 3 * * *' }],
        agents: [{ id: 'a-legacy', name: 'JAYNE' }],
      }),
      'utf-8',
    );
    process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

    vi.resetModules();
    const { dbOperations, closeDatabase } = await import('./index.js');
    try {
      expect(dbOperations.getCollection('taskSchedules').map((row) => row.id)).toEqual(['t-legacy']);
      expect(dbOperations.getCollection('tasks')).toEqual([]);
    } finally {
      closeDatabase();
    }
  });
});
