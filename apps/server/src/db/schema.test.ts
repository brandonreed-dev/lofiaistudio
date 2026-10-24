import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupIsolatedStore } from '../test-utils/cleanupStore.js';

/**
 * The drizzle schema file against the database the migrations actually create.
 *
 * `schema.ts` was at 80/100/**0** functions: the four `sqliteTable` declarations are used by
 * `db/index.ts` for its queries, but the index-builder callback is invoked by drizzle only when
 * it *generates* SQL — never at runtime — so nothing in the suite ever reached it.
 *
 * This is the test that should have existed instead of a coverage number: the file is a
 * *declaration* of the same tables `db/migrations.ts` creates in raw SQL, and nothing tied the
 * two together. A column renamed in one and not the other would have been found by a failing
 * query in production. So the assertions compare the declarations with the live database —
 * table by table, column by column, index by index — which also runs the builder.
 *
 * The symbols are drizzle's own (`drizzle:Columns` and `drizzle:ExtraConfigBuilder`); they are
 * internal, so this suite is the one place that touches them, and it fails loudly rather than
 * silently skipping if they move.
 */

let storeHandle: typeof import('./index.js').storeHandle;
let schema: typeof import('./schema.js');
let root: string;

/** The columns a drizzle table declares, by name. */
function declaredColumns(table: object) {
  const columns = Object.getOwnPropertySymbols(table).find((symbol) => String(symbol).includes('drizzle:Columns'));
  if (!columns) throw new Error('drizzle changed its column symbol');
  const map = (table as Record<symbol, Record<string, { name: string; primary: boolean; notNull: boolean }>>)[columns];
  return Object.values(map);
}

/** The indexes a drizzle table declares, by name. */
function declaredIndexes(table: object) {
  const builder = Object.getOwnPropertySymbols(table).find((symbol) =>
    String(symbol).includes('drizzle:ExtraConfigBuilder'),
  );
  if (!builder) throw new Error('drizzle changed its extras symbol');
  const build = (table as Record<symbol, (self: unknown) => Array<{ config: unknown }>>)[builder];
  return build(table).map(
    (entry) => entry.config as { name?: string; unique?: boolean; columns?: Array<{ name: string }> },
  );
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-schema-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  // Importing `db/index.js` runs the migrations, so the database exists before any assertion.
  ({ storeHandle } = await import('./index.js'));
  schema = await import('./schema.js');
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

describe('the declared schema and the migrated database', () => {
  /** The live database, migrated by the import above. */
  function database() {
    return storeHandle();
  }

  /** The columns SQLite has for `table`, by name. */
  function actualColumns(table: string) {
    return database().prepare(`PRAGMA table_info(${table})`).all() as unknown as Array<{
      name: string;
      notnull: number;
      pk: number;
    }>;
  }

  /** The indexes SQLite has for `table`, by name. */
  function actualIndexes(table: string) {
    const listed = database().prepare(`PRAGMA index_list(${table})`).all() as unknown as Array<{
      name: string;
      unique: number;
    }>;
    return listed.map((index) => ({
      name: index.name,
      unique: index.unique === 1,
      columns: (database().prepare(`PRAGMA index_info(${index.name})`).all() as unknown as Array<{ name: string }>).map(
        (column) => column.name,
      ),
    }));
  }

  const TABLES = [
    { name: 'collections', table: () => schema.collections },
    { name: 'settings', table: () => schema.settings },
    { name: 'runtime_connections', table: () => schema.runtimeConnections },
    { name: 'applied_migrations', table: () => schema.appliedMigrations },
  ] as const;

  it('declares exactly the tables the migrations create', () => {
    const created = (
      database().prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as unknown as Array<{
        name: string;
      }>
    ).map((row) => row.name);

    for (const { name, table } of TABLES) {
      expect(created, `${name} is declared but not created`).toContain(name);
      // The declaration is only meaningful if it is readable at all.
      expect(declaredColumns(table()).length).toBeGreaterThan(0);
    }
  });

  it('agrees on every column, and on which one is the primary key', () => {
    for (const { name, table } of TABLES) {
      const actual = actualColumns(name);
      const declared = declaredColumns(table());

      expect(
        declared.map((column) => column.name).sort(),
        `${name} declares different columns than the migration creates`,
      ).toEqual(actual.map((column) => column.name).sort());

      // A primary key in one place and not the other is the drift that silently breaks upserts.
      const declaredPk = declared.filter((column) => column.primary).map((column) => column.name);
      const actualPk = actual.filter((column) => column.pk > 0).map((column) => column.name);
      expect(declaredPk.sort(), `${name} disagrees about its primary key`).toEqual(actualPk.sort());

      // `NOT NULL` is the other half of a column's contract. The primary key is excluded:
      // SQLite reports `notnull: 0` for an `INTEGER PRIMARY KEY` (it aliases the rowid and
      // cannot be null, but `PRAGMA table_info` does not say so), while drizzle marks it
      // `notNull` — so comparing it would be comparing two spellings of the same fact.
      const declaredNotNull = declared
        .filter((column) => column.notNull && !column.primary)
        .map((column) => column.name);
      const actualNotNull = actual
        .filter((column) => column.notnull === 1 && column.pk === 0)
        .map((column) => column.name);
      expect(declaredNotNull.sort(), `${name} disagrees about its NOT NULL columns`).toEqual(actualNotNull.sort());
    }
  });

  it('declares the two indexes the migration creates for `collections`, and nothing else', () => {
    const declared = declaredIndexes(schema.collections);
    const actual = actualIndexes('collections');

    // The builder is what this test exists to reach: drizzle only calls it when generating SQL.
    expect(declared.map((index) => index.name).sort()).toEqual(['collections_name_id_idx', 'collections_name_idx']);
    expect(actual.map((index) => index.name).sort()).toEqual(['collections_name_id_idx', 'collections_name_idx']);

    const unique = declared.find((index) => index.name === 'collections_name_id_idx');
    expect(unique?.unique).toBe(true);
    expect(unique?.columns?.map((column) => column.name)).toEqual(['name', 'id']);
    expect(actual.find((index) => index.name === 'collections_name_id_idx')).toMatchObject({
      unique: true,
      columns: ['name', 'id'],
    });

    const byName = declared.find((index) => index.name === 'collections_name_idx');
    expect(byName?.unique).toBe(false);
    expect(byName?.columns?.map((column) => column.name)).toEqual(['name']);
    expect(actual.find((index) => index.name === 'collections_name_idx')).toMatchObject({
      unique: false,
      columns: ['name'],
    });
  });

  it('declares the columns the JSON store itself relies on', () => {
    // Named individually because these are the ones the store depends on: the sequence that
    // keeps creation order, the `(name, id)` pair the upsert targets, and the payload. The
    // names are the SQL ones — the JS property is `updatedAt`, the column is `updated_at`.
    expect(
      declaredColumns(schema.collections)
        .map((column) => column.name)
        .sort(),
    ).toEqual(['data', 'id', 'name', 'seq', 'updated_at']);
    expect(
      declaredColumns(schema.settings)
        .map((column) => column.name)
        .sort(),
    ).toEqual(['key', 'value']);
    expect(
      declaredColumns(schema.runtimeConnections)
        .map((column) => column.name)
        .sort(),
    ).toEqual(['type', 'value']);
    expect(
      declaredColumns(schema.appliedMigrations)
        .map((column) => column.name)
        .sort(),
    ).toEqual(['applied_at', 'id']);
  });
});
