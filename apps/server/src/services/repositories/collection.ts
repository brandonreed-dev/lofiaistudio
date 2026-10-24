import type { Patch } from '@lofiaistudio/shared';
import type { CollectionName } from '../../db/index.js';
import { dbOperations } from '../../db/index.js';

/**
 * A typed handle on one collection.
 *
 * This is the boundary the rest of the server talks to: routes and services name
 * a *domain* repository (`agentRepository`, `inboxMessageRepository`) instead of
 * a store collection and a generic, so the collection name is written once and
 * the row type is checked at every call site.
 *
 * `T` is deliberately unbounded — most collections are keyed by `id`, but a few
 * (`emailTags`) are loose rows without one, and `list`/`replace` are meaningful
 * for those too. The id-taking methods take the id as an argument.
 */
export interface CollectionRepository<T> {
  /** Every row, in insertion order. */
  list(): T[];
  /** Insert or replace one row, keyed by its id. */
  add(item: T & { id: string }): T;
  /**
   * Merge `patch` into the row with `id`; `undefined` when it does not exist.
   *
   * The patch is a {@link Patch}, not a `Partial`: a key set explicitly to
   * `undefined` **clears** the stored value, which `Partial` cannot express under
   * `exactOptionalPropertyTypes`. That is how the login handler drops a lapsed
   * `lockedUntil` — a key that is merely absent from the patch would come
   * straight back from the stored row, since the merge is a spread.
   */
  update(id: string, patch: Patch<T>): T | undefined;
  /** Delete the row with `id`; false when it did not exist. */
  remove(id: string): boolean;
  /** Replace the whole collection. */
  replace(items: T[]): void;
}

export function collectionRepository<T>(name: CollectionName): CollectionRepository<T> {
  return {
    list: () => dbOperations.getCollection<T>(name),
    add: (item) => dbOperations.addToCollection(name, item) as T,
    update: (id, patch) =>
      dbOperations.updateInCollection<{ id: string } & T>(name, id, patch as unknown as Partial<{ id: string } & T>) as
        T | undefined,
    remove: (id) => dbOperations.deleteFromCollection(name, id),
    replace: (items) => dbOperations.setCollection(name, items as unknown as Record<string, unknown>[]),
  };
}
