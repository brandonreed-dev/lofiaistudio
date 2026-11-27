/**
 * Schema migrations for the SQLite store.
 *
 * Kept as **code**, not `.sql` assets, so the compiled output is self-contained:
 * production runs `node dist/index.js`, and a migrations *folder* would need a
 * copy step in the build (and would silently drift from the schema if it were
 * forgotten). Each entry is applied once, in order, inside a transaction, and
 * recorded in `applied_migrations`.
 *
 * To change the schema: update `schema.ts`, add a new entry here with the DDL,
 * and never edit an entry that has already shipped.
 *
 * The DDL is written by hand rather than generated: `drizzle-kit` cannot run
 * against the `drizzle-orm` release candidate this app pins — its CLI imports a
 * `drizzle-orm/_relations` subpath that the rc no longer ships. `drizzle-orm`
 * itself (the typed query builder) is what the store is built on.
 */

export interface Migration {
  /** Stable id recorded in `applied_migrations`; never reuse or rename. */
  id: string;
  /** One or more statements, executed in a single transaction. */
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    id: '0000_init',
    sql: `
      CREATE TABLE IF NOT EXISTS collections (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        id TEXT NOT NULL,
        data TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS collections_name_id_idx ON collections (name, id);
      CREATE INDEX IF NOT EXISTS collections_name_idx ON collections (name);

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS runtime_connections (
        type TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `,
  },
  {
    /**
     * The scheduled-work collection moved from `tasks` to `taskSchedules`.
     *
     * The app grew a second, unrelated `tasks` domain — the Kanban board (see
     * `docs/tasks-board.md`) — so the schedules had to give the name up. The
     * rename is a pure row move: the entity JSON is unchanged, so nothing has to
     * be re-validated and a rollback is `UPDATE collections SET name = 'tasks'
     * WHERE name = 'taskSchedules'` (only safe while the board is still empty).
     *
     * A pre-SQLite JSON store never sees this: its import maps the old key too
     * (`LEGACY_COLLECTION_ALIASES` in `db/index.ts`), because the import runs
     * after migrations.
     */
    id: '0001_rename_tasks_to_task_schedules',
    sql: `UPDATE collections SET name = 'taskSchedules' WHERE name = 'tasks';`,
  },
  {
    /**
     * Stop the old seed's demo work from polluting real figures.
     *
     * The first seed shipped two enabled schedules and two fabricated activity rows. On an
     * install with no models the daily pipeline called runtimes that were not there, so the
     * Dashboard and Activity showed failures for work nobody asked for; the schedules also
     * claimed `lastStatus: 'completed'` for runs that never happened.
     *
     * Only the exact seeded ids are touched, and only while they still look untouched
     * (`enabled` is still true). A row the user switched on deliberately keeps its state.
     */
    id: '0003_disable_seeded_demo_work',
    sql: `
      UPDATE collections
      SET data = json_set(data, '$.enabled', json('false'))
      WHERE name = 'taskSchedules'
        AND id IN ('task-daily-shorts', 'task-runtime-check')
        AND json_extract(data, '$.enabled') = 1;

      UPDATE collections
      SET data = json_remove(data, '$.lastStatus')
      WHERE name = 'taskSchedules'
        AND id IN ('task-daily-shorts', 'task-runtime-check')
        AND json_extract(data, '$.lastStatus') = 'completed'
        AND json_extract(data, '$.lastRunAt') IS NULL;

      DELETE FROM collections
      WHERE name = 'activity'
        AND id IN ('activity-seed-1', 'activity-seed-2');
    `,
  },
  {
    /**
     * The vector index's two tables.
     *
     * The first **columnar** tables in the store, and deliberately so: `collections`
     * keeps every entity as one JSON blob because callers read a whole collection and
     * filter in memory, but a vector index is the opposite shape — embeddings are
     * large, written per chunk, and queried by collection. `db/schema.ts` anticipated
     * exactly this ("add the table, backfill from `collections`, and switch the
     * accessor").
     *
     * `vector_chunks.embedding` holds a `Float32Array`'s bytes (4 per dimension, so
     * ~3 KB per 768-dimension chunk). `dim` is stored beside it rather than read from
     * the blob's length, so a truncated row is detectable instead of silently
     * producing a short vector.
     *
     * `size`/`modified_at` are what make a file's indexed copy comparable with the file
     * on disk without re-reading it — a folder listing annotates itself from these two
     * columns alone. `content_hash` is the second, decisive comparison: a file whose size
     * and mtime moved but whose bytes did not (a `touch`, a checkout, a copy that preserved
     * the times) is recognised without paying for a second embedding run.
     */
    id: '0002_vector_index',
    sql: `
      CREATE TABLE IF NOT EXISTS vector_collections (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        source_id TEXT NOT NULL,
        path TEXT NOT NULL,
        model_id TEXT NOT NULL,
        runtime TEXT NOT NULL,
        dimensions INTEGER NOT NULL DEFAULT 0,
        metric TEXT NOT NULL DEFAULT 'cosine',
        chunk_chars INTEGER NOT NULL,
        chunk_overlap INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'idle',
        last_error TEXT,
        last_indexed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS vector_chunks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        collection_id TEXT NOT NULL,
        source_id TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        text TEXT NOT NULL,
        dim INTEGER NOT NULL,
        embedding BLOB NOT NULL,
        size INTEGER,
        modified_at TEXT,
        content_hash TEXT
      );

      CREATE INDEX IF NOT EXISTS vector_chunks_collection_idx ON vector_chunks (collection_id);
      CREATE INDEX IF NOT EXISTS vector_chunks_file_idx
        ON vector_chunks (collection_id, source_id, relative_path);
    `,
  },
];

/** The minimal slice of `node:sqlite`'s `DatabaseSync` this module needs. */
export interface MigrationDatabase {
  exec(sql: string): void;
  prepare(sql: string): { all(): unknown[]; run(...params: unknown[]): unknown };
}

/**
 * Apply every pending migration. Safe to call on every startup; already-applied
 * ids are skipped. Throws (rolling back) if a migration fails, so a partial
 * schema is never recorded as done.
 */
export function applyMigrations(database: MigrationDatabase, log: (message: string) => void = () => {}): string[] {
  database.exec(`
    CREATE TABLE IF NOT EXISTS applied_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set(
    database
      .prepare('SELECT id FROM applied_migrations')
      .all()
      .map((row) => String((row as { id: unknown }).id)),
  );

  const record = database.prepare('INSERT INTO applied_migrations (id, applied_at) VALUES (?, ?)');
  const newlyApplied: string[] = [];

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) continue;

    database.exec('BEGIN');
    try {
      database.exec(migration.sql);
      record.run(migration.id, new Date().toISOString());
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw new Error(
        `Migration ${migration.id} failed and was rolled back: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    newlyApplied.push(migration.id);
    log(`Applied migration ${migration.id}`);
  }

  return newlyApplied;
}
