import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * The store handle every route write goes through.
 *
 * `collectionRepository` is the boundary the rest of the server talks to, and two of its
 * rules are load-bearing in ways a route test cannot show:
 *
 * - **`update` merges**, so a patch is judged against the row it would produce — that is why
 *   `PUT` can send three fields and leave the rest alone.
 * - **A key set to `undefined` clears.** The signature is `Patch<T>`, not `Partial<T>`,
 *   precisely because `exactOptionalPropertyTypes` makes "absent" and "explicitly cleared"
 *   different things. The login handler relies on it to drop a lapsed `lockedUntil`; with a
 *   `Partial`, the stored value would come straight back from the spread and a lockout would
 *   never lift.
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-collection-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;
process.env.LOFIAISTUDIO_BUNDLE_DIR = '';

let collectionRepository: typeof import('./collection.js').collectionRepository;

beforeAll(async () => {
  ({ collectionRepository } = await import('./collection.js'));
});

afterAll(async () => {
  await cleanupIsolatedStore(configDir);
});

interface Row {
  id: string;
  name?: string;
  lockedUntil?: string;
  note?: string;
}

describe('collectionRepository', () => {
  it('adds, lists, updates and removes one row', () => {
    const repo = collectionRepository<Row>('agents');

    repo.replace([]);
    repo.add({ id: 'a', name: 'Alpha' });

    expect(repo.list()).toEqual([{ id: 'a', name: 'Alpha' }]);

    const updated = repo.update('a', { name: 'Bravo' });
    expect(updated?.name).toBe('Bravo');

    expect(repo.remove('a')).toBe(true);
    expect(repo.remove('a')).toBe(false);
    expect(repo.list()).toEqual([]);
  });

  it('merges a patch rather than replacing the row', async () => {
    const repo = collectionRepository<Row>('skills');
    repo.replace([{ id: 's', name: 'Skill', note: 'keep me' }]);

    repo.update('s', { name: 'Renamed' });

    expect(repo.list()[0]).toEqual({ id: 's', name: 'Renamed', note: 'keep me' });
  });

  it('clears a key that a patch sets to undefined', async () => {
    // The `Patch<T>` rule: this is how a lapsed lockout is lifted, and it is the one
    // behaviour `Partial<T>` cannot express.
    const repo = collectionRepository<Row>('users');
    repo.replace([{ id: 'u', name: 'Ada', lockedUntil: '2026-01-01T00:00:00.000Z' }]);

    repo.update('u', { lockedUntil: undefined });

    expect(repo.list()[0]).not.toHaveProperty('lockedUntil');
    expect(repo.list()[0]?.name).toBe('Ada');
  });

  it('returns undefined when the row does not exist', () => {
    const repo = collectionRepository<Row>('tasks');
    repo.replace([]);

    expect(repo.update('absent', { name: 'x' })).toBeUndefined();
    expect(repo.remove('absent')).toBe(false);
  });

  it('replaces the whole collection in order', () => {
    const repo = collectionRepository<Row>('projects');
    repo.replace([{ id: '1' }, { id: '2' }]);

    expect(repo.list().map((row) => row.id)).toEqual(['1', '2']);
  });
});
