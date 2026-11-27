import { existsSync, mkdtempSync, rmSync } from 'fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JAYNE_AGENT_ID } from '@lofiaistudio/shared';

/**
 * Characterization tests for the JSON-file "database" facade.
 *
 * `db/index.ts` is replaced by SQLite + Drizzle in Step 5, behind a repository
 * layer. These tests pin the two surfaces callers depend on today:
 *
 *  - the **legacy specific** methods (`getJobs`/`addJob`, `addChatSession`,
 *    `getChatMessages`, `setRuntimeConnection`, `addUsageLog`), and
 *  - the **generic collection** CRUD (`getCollection`/`addToCollection`/
 *    `updateInCollection`/`deleteFromCollection`/`setCollection`),
 *
 * plus the seeding performed by `initializeDatabase()`. Step 5 must keep all of
 * it working (behavior-preserving); only the storage engine changes.
 *
 * The corrupt-file behavior is characterized separately in
 * `index.corruption.test.ts` because it needs a fresh module instance.
 */

// Isolated config dir — must be set before the (dynamic) import so the module
// captures the tmp path at load time.
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-db-test-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

const { dbOperations, initializeDatabase, closeDatabase } = await import('./index.js');
const { DATABASE_FILE_NAME, dataDir, dbPath } = await import('../services/paths.js');
const { LOFIAISTUDIO_PROJECT_ID } = await import('../seed/lofiaistudio-project.js');

type Row = Record<string, unknown>;

const ids = (collection: Parameters<typeof dbOperations.getCollection>[0]) =>
  dbOperations.getCollection<Row>(collection).map((row) => row.id);

describe('db/index', () => {
  beforeAll(() => {
    initializeDatabase();
  });

  afterAll(() => {
    // Close first: an open handle keeps the directory locked on Windows.
    closeDatabase();
    rmSync(configDir, { recursive: true, force: true });
  });

  it('pins both the media root and the store location to LOFIAISTUDIO_CONFIG_DIR', () => {
    expect(dataDir()).toBe(configDir);
    expect(dbPath()).toBe(join(configDir, DATABASE_FILE_NAME));
    expect(existsSync(configDir)).toBe(true);
  });

  describe('initializeDatabase seeding', () => {
    it('seeds the JAYNE agent with its system prompt', () => {
      const jayne = dbOperations.getCollection<Row>('agents').find((a) => a.id === JAYNE_AGENT_ID);
      expect(jayne).toBeDefined();
      expect(String(jayne!.systemPrompt)).toContain('LoFi AI Studio');
      expect(jayne!.capabilities).toBeTypeOf('object');
    });

    it('seeds the default reddit HTTP skills', () => {
      const skills = dbOperations.getCollection<Row>('skills');
      expect(skills.some((s) => s.id === 'skill-reddit-subreddit-top')).toBe(true);
      expect(skills.some((s) => s.id === 'skill-reddit-topic-comments')).toBe(true);
    });

    it('seeds workflows, task schedules, projects and integrations, with no demo work', () => {
      expect(ids('workflows')).toEqual(expect.arrayContaining(['workflow-daily-shorts', 'workflow-runtime-check']));
      // The schedule collection is `taskSchedules` (migration 0001); `tasks` is the
      // Kanban board and is seeded empty.
      expect(ids('taskSchedules')).toContain('task-daily-shorts');
      expect(ids('tasks')).toEqual([]);
      expect(ids('projects')).toEqual(
        expect.arrayContaining(['project-ai-clips', 'project-internal', LOFIAISTUDIO_PROJECT_ID]),
      );
      expect(dbOperations.getCollection('integrations').length).toBeGreaterThanOrEqual(3);

      // Seeded schedules are examples, not work: a fresh install must not call runtimes it
      // does not have, and it must not claim a run that never happened.
      for (const id of ['task-daily-shorts', 'task-runtime-check']) {
        const schedule = dbOperations.getCollection<Row>('taskSchedules').find((row) => row.id === id);
        expect(schedule?.enabled).toBe(false);
        expect(schedule).not.toHaveProperty('lastStatus');
      }
      // Nothing has happened yet, so the Activity log starts empty.
      expect(dbOperations.getCollection('activity')).toEqual([]);
    });

    it('seeds app settings, including the output dir under the config dir', () => {
      const settings = dbOperations.getSetting<{ outputDir: string; runtimes: Record<string, string> }>('app');
      expect(settings).toBeDefined();
      expect(settings!.outputDir).toBe(join(configDir, 'outputs'));
      expect(settings!.runtimes.ollama).toBe('http://localhost:11434');
      expect(existsSync(settings!.outputDir)).toBe(true);
    });

    it('is idempotent — a second call does not duplicate seeded rows', () => {
      const before = {
        agents: dbOperations.getCollection('agents').length,
        skills: dbOperations.getCollection('skills').length,
        workflows: dbOperations.getCollection('workflows').length,
        projects: dbOperations.getCollection('projects').length,
      };

      initializeDatabase();

      expect(dbOperations.getCollection('agents').length).toBe(before.agents);
      expect(dbOperations.getCollection('skills').length).toBe(before.skills);
      expect(dbOperations.getCollection('workflows').length).toBe(before.workflows);
      expect(dbOperations.getCollection('projects').length).toBe(before.projects);
    });
  });

  describe('settings', () => {
    it('round-trips a setting', () => {
      expect(dbOperations.getSetting('test.key')).toBeUndefined();
      dbOperations.setSetting('test.key', { nested: true });
      expect(dbOperations.getSetting('test.key')).toEqual({ nested: true });
    });
  });

  describe('generic collection CRUD', () => {
    it('adds, reads, updates and deletes an entity', () => {
      const created = dbOperations.addToCollection<{ id: string; name: string }>('agents', {
        id: 'agent-crud',
        name: 'CRUD Agent',
      });
      expect(created.id).toBe('agent-crud');
      expect(ids('agents')).toContain('agent-crud');

      const updated = dbOperations.updateInCollection<{ id: string; name: string }>('agents', 'agent-crud', {
        name: 'Renamed',
      });
      expect(updated?.name).toBe('Renamed');
      // The id is preserved even if the update payload tries to change it.
      expect(updated?.id).toBe('agent-crud');

      expect(dbOperations.deleteFromCollection('agents', 'agent-crud')).toBe(true);
      expect(ids('agents')).not.toContain('agent-crud');
    });

    it('returns undefined / false for unknown ids instead of throwing', () => {
      expect(dbOperations.updateInCollection('agents', 'no-such-agent', { name: 'x' })).toBeUndefined();
      expect(dbOperations.deleteFromCollection('agents', 'no-such-agent')).toBe(false);
    });

    it('replaces an entire collection with setCollection', () => {
      dbOperations.setCollection('webhooks', [{ id: 'wh-1' }, { id: 'wh-2' }]);
      expect(ids('webhooks')).toEqual(['wh-1', 'wh-2']);

      dbOperations.setCollection('webhooks', [{ id: 'wh-3' }]);
      expect(ids('webhooks')).toEqual(['wh-3']);
    });
  });

  describe('legacy specific APIs (must survive the SQLite migration)', () => {
    it('jobs', () => {
      dbOperations.addJob({ id: 'job-1', status: 'queued' });
      expect(dbOperations.getJobs().some((j) => j.id === 'job-1')).toBe(true);

      dbOperations.updateJob('job-1', { status: 'done' });
      expect(dbOperations.getJobs().find((j) => j.id === 'job-1')?.status).toBe('done');
    });

    it('chat sessions and messages (messages are filtered by sessionId)', () => {
      dbOperations.addChatSession({ id: 'sess-1', name: 'One' });
      dbOperations.addChatSession({ id: 'sess-2', name: 'Two' });
      dbOperations.addChatMessage({ id: 'msg-1', sessionId: 'sess-1', content: 'hi' });
      dbOperations.addChatMessage({ id: 'msg-2', sessionId: 'sess-2', content: 'other' });

      expect(dbOperations.getChatSessions().map((s) => s.id)).toEqual(expect.arrayContaining(['sess-1', 'sess-2']));
      expect(dbOperations.getChatMessages('sess-1').map((m) => m.id)).toEqual(['msg-1']);
    });

    it('runtime connections are keyed by runtime type', () => {
      expect(dbOperations.getRuntimeConnection('ollama')).toBeUndefined();
      dbOperations.setRuntimeConnection('ollama', { connected: true });
      expect(dbOperations.getRuntimeConnection('ollama')).toEqual({ connected: true });
    });

    it('usage log', () => {
      const before = dbOperations.getUsageLog().length;
      dbOperations.addUsageLog({ id: 'usage-1', tokens: 10 });
      expect(dbOperations.getUsageLog().length).toBe(before + 1);
    });
  });

  describe('persistence', () => {
    it('writes each mutation through to the SQLite store', () => {
      dbOperations.addToCollection('agents', { id: 'agent-persisted', name: 'Persisted' });

      // Read it back through a *separate* connection: that proves it reached the
      // file rather than living in a process-local cache.
      const probe = new DatabaseSync(dbPath());
      try {
        const rows = probe.prepare("SELECT data FROM collections WHERE name = 'agents'").all() as Array<{
          data: string;
        }>;
        const agents = rows.map((row) => JSON.parse(row.data) as Row);
        expect(agents.some((agent) => agent.id === 'agent-persisted')).toBe(true);
      } finally {
        probe.close();
      }
    });

    it('updates one row in place instead of rewriting the whole store', () => {
      dbOperations.addToCollection('skills', { id: 'skill-row-check', name: 'Row check' });

      const before = new DatabaseSync(dbPath());
      const seqBefore = before
        .prepare("SELECT seq FROM collections WHERE name = 'skills' AND id = ?")
        .get('skill-row-check') as { seq: number };
      before.close();

      dbOperations.updateInCollection('skills', 'skill-row-check', { name: 'Renamed' });

      const probe = new DatabaseSync(dbPath());
      try {
        const after = probe
          .prepare("SELECT seq, data FROM collections WHERE name = 'skills' AND id = ?")
          .get('skill-row-check') as { seq: number; data: string };
        // The row keeps its position, so collection order is stable across edits.
        expect(after.seq).toBe(seqBefore.seq);
        expect(JSON.parse(after.data).name).toBe('Renamed');
      } finally {
        probe.close();
      }
    });

    it('stores only one row per entity (no whole-collection duplication)', () => {
      dbOperations.addToCollection('webhooks', { id: 'wh-row-check', url: 'https://example.test' });
      const probe = new DatabaseSync(dbPath());
      try {
        const row = probe
          .prepare("SELECT COUNT(*) AS n FROM collections WHERE name = 'webhooks' AND id = ?")
          .get('wh-row-check') as { n: number };
        expect(Number(row.n)).toBe(1);
      } finally {
        probe.close();
      }
    });
  });
});
