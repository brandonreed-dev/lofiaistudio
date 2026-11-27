import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS, applyMigrations } from './migrations.js';

/**
 * Schema migrations.
 *
 * Only two things are worth pinning here, and both are about *not* damaging data:
 * every pending migration runs exactly once (recorded in `applied_migrations`), and
 * the `tasks` → `taskSchedules` rename moves rows without touching their JSON.
 *
 * The pre-0001 state is built by hand rather than by asking `applyMigrations` for a
 * subset: the point is to prove the rename works against a database that already has
 * the schema and rows, which is exactly what an installed Studio looks like.
 */

/** The 0000 schema, so a test can create a "database from before the rename". */
const SCHEMA_0000 = `
  CREATE TABLE IF NOT EXISTS collections (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    id TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS collections_name_id_idx ON collections (name, id);
  CREATE INDEX IF NOT EXISTS collections_name_idx ON collections (name);
`;

function insertRow(database: DatabaseSync, name: string, id: string, data: unknown): void {
  database
    .prepare('INSERT INTO collections (name, id, data, updated_at) VALUES (?, ?, ?, ?)')
    .run(name, id, JSON.stringify(data), '2026-01-01T00:00:00.000Z');
}

function collectionOf(database: DatabaseSync, id: string): { name: string; data: string } | undefined {
  const row = database.prepare('SELECT name, data FROM collections WHERE id = ?').get(id) as
    { name: string; data: string } | undefined;
  return row;
}

describe('applyMigrations', () => {
  it('applies every migration once and reports nothing to do afterwards', () => {
    const database = new DatabaseSync(':memory:');

    expect(applyMigrations(database)).toEqual(MIGRATIONS.map((migration) => migration.id));
    // Idempotent: a second startup must not replay anything.
    expect(applyMigrations(database)).toEqual([]);

    database.close();
  });

  it('moves scheduled tasks from `tasks` to `taskSchedules` without rewriting them', () => {
    const database = new DatabaseSync(':memory:');
    database.exec(SCHEMA_0000);
    const schedule = { id: 't1', name: 'Daily', cron: '0 6 * * *', enabled: true };
    insertRow(database, 'tasks', 't1', schedule);
    insertRow(database, 'agents', 'a1', { id: 'a1', name: 'JAYNE' });

    const applied = applyMigrations(database);

    expect(applied).toContain('0001_rename_tasks_to_task_schedules');
    // The row moved collection but kept its id and its exact payload — the rename is a
    // row move, not a re-encode, so nothing has to be re-validated.
    expect(collectionOf(database, 't1')).toEqual({ name: 'taskSchedules', data: JSON.stringify(schedule) });
    // Other collections are untouched, and the board's `tasks` collection is now free.
    expect(collectionOf(database, 'a1')?.name).toBe('agents');
    const remainingTasks = database.prepare("SELECT COUNT(*) AS n FROM collections WHERE name = 'tasks'").get() as {
      n: number;
    };
    expect(Number(remainingTasks.n)).toBe(0);

    database.close();
  });

  it('disables the old seeded demo work and removes its fabricated activity', () => {
    const database = new DatabaseSync(':memory:');
    database.exec(SCHEMA_0000);
    insertRow(database, 'taskSchedules', 'task-daily-shorts', {
      id: 'task-daily-shorts',
      enabled: true,
      lastStatus: 'completed',
    });
    insertRow(database, 'taskSchedules', 'task-runtime-check', {
      id: 'task-runtime-check',
      enabled: true,
      lastStatus: 'completed',
    });
    // A schedule with a real run behind it keeps its status: the migration only clears the
    // fabricated one (no `lastRunAt`).
    insertRow(database, 'taskSchedules', 'task-mine', {
      id: 'task-mine',
      enabled: true,
      lastStatus: 'completed',
      lastRunAt: '2026-01-01T00:00:00.000Z',
    });
    insertRow(database, 'activity', 'activity-seed-1', { id: 'activity-seed-1' });
    insertRow(database, 'activity', 'activity-seed-2', { id: 'activity-seed-2' });
    insertRow(database, 'activity', 'activity-real', { id: 'activity-real' });

    applyMigrations(database);

    const daily = JSON.parse(collectionOf(database, 'task-daily-shorts')!.data);
    const runtime = JSON.parse(collectionOf(database, 'task-runtime-check')!.data);
    const mine = JSON.parse(collectionOf(database, 'task-mine')!.data);
    expect(daily.enabled).toBe(false);
    expect(runtime.enabled).toBe(false);
    expect(daily).not.toHaveProperty('lastStatus');
    expect(runtime).not.toHaveProperty('lastStatus');
    expect(mine.lastStatus).toBe('completed');

    const activityIds = (
      database.prepare("SELECT id FROM collections WHERE name = 'activity' ORDER BY id").all() as { id: string }[]
    ).map((row) => row.id);
    expect(activityIds).toEqual(['activity-real']);

    database.close();
  });

  it('is a no-op on an empty database', () => {
    const database = new DatabaseSync(':memory:');

    expect(() => applyMigrations(database)).not.toThrow();
    expect(database.prepare('SELECT COUNT(*) AS n FROM collections').get()).toEqual({ n: 0 });

    database.close();
  });
});
