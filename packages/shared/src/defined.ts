/**
 * Builds a one-key object, or an empty object when the value is `undefined`.
 *
 * `exactOptionalPropertyTypes` distinguishes an *absent* optional property from
 * one explicitly set to `undefined`, so an object literal may not pass
 * `{ stream: undefined }` to a target typed `{ stream?: boolean }`. Spreading
 * this helper keeps the key out entirely:
 *
 * ```ts
 * { model, ...defined('stream', input.stream) }
 * ```
 *
 * That also matches what `JSON.stringify` does with `undefined` values, so the
 * serialized payload is byte-for-byte what it was before.
 */
export function defined<K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } {
  return value === undefined ? {} : ({ [key]: value } as { [P in K]: V });
}

/**
 * A merge-patch for `T`: every key is optional *and* may be explicitly set to
 * `undefined` in order to clear it.
 *
 * `Partial<T>` cannot express that under `exactOptionalPropertyTypes`, which
 * deliberately separates an absent key from one set to `undefined`. For a setter
 * that spreads its patch over existing state — `{ ...state, ...patch }` — that
 * difference is the whole point, so the patch type has to say so.
 */
export type Patch<T> = { [K in keyof T]?: T[K] | undefined };

/**
 * Applies a {@link Patch} to `base`, *deleting* any key the patch sets to
 * `undefined`.
 *
 * This is the merge step a `Patch` implies. `{ ...base, ...patch }` would leave
 * an explicit `undefined` behind — which `exactOptionalPropertyTypes` treats as
 * different from the key being absent, and which would then not type-check as
 * `T`.
 */
export function applyPatch<T extends object>(base: T, patch: Patch<T>): T {
  const result = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete (result as Record<string, unknown>)[key];
    else (result as Record<string, unknown>)[key] = value;
  }
  return result;
}
