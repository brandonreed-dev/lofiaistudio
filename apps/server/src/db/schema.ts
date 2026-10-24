import { sqliteTable, text, index, integer, uniqueIndex } from 'drizzle-orm/sqlite-core';

/**
 * Drizzle schema for the Studio store.
 *
 * **Shape choice — keyed-JSON rows.** Every entity is stored as one row keyed by
 * `(name, id)` with the entity itself as JSON. The application never queries by
 * column: `dbOperations` hands callers a whole collection and they filter in
 * memory, so columnar tables would add mapping code (and a large blast radius)
 * without buying a single query. What the JSON store actually cost was *write
 * amplification* — it rewrote the entire 30 MB file on every mutation — and
 * SQLite fixes that regardless of row shape: a mutation is now one row upsert.
 *
 * Columnar tables per entity remain a straightforward later change: add the
 * table, backfill from `collections`, and switch the accessor. Nothing else in
 * the app needs to know.
 *
 * **The vector index is that change, made once.** `vector_collections` and
 * `vector_chunks` (migration `0002_vector_index`) are real columnar tables, because
 * embeddings are the opposite shape from every other entity: large, written per chunk,
 * and queried by collection. Their accessor is `services/vectors/vectorRepository.ts`
 * and their DDL is in `db/migrations.ts`; they are deliberately not mirrored here as
 * unused drizzle definitions, since the repository owns that SQL.
 */

/** One row per entity: `data` holds the entity JSON. */
export const collections = sqliteTable(
  'collections',
  {
    /**
     * Insertion sequence. Doubles as the primary key so reads can return a
     * collection in creation order (an upsert keeps the existing `seq`, so an
     * update never reorders a list).
     */
    seq: integer('seq').primaryKey({ autoIncrement: true }),
    /** Collection name (e.g. `agents`, `chatMessages`). */
    name: text('name').notNull(),
    /** Entity id. */
    id: text('id').notNull(),
    /** Entity as JSON. */
    data: text('data').notNull(),
    /** ISO timestamp of the last write, for diagnostics. */
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('collections_name_id_idx').on(table.name, table.id),
    index('collections_name_idx').on(table.name),
  ],
);

/** Application settings, one row per key (the JSON store had one `settings` object). */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

/** Persisted runtime connection state, one row per runtime type. */
export const runtimeConnections = sqliteTable('runtime_connections', {
  type: text('type').primaryKey(),
  value: text('value').notNull(),
});

/** Applied migration ids, so startup migrations run exactly once. */
export const appliedMigrations = sqliteTable('applied_migrations', {
  id: text('id').primaryKey(),
  appliedAt: text('applied_at').notNull(),
});
