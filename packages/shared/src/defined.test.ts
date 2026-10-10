import { describe, expect, it } from 'vitest';
import { defined, applyPatch, type Patch } from './defined.js';

/**
 * Tests for the two `exactOptionalPropertyTypes` helpers.
 *
 * Both exist to preserve a distinction the type system enforces and a spread
 * destroys: an *absent* key versus one explicitly set to `undefined`. That
 * distinction is the entire behaviour, so it is what these pin.
 */
describe('defined', () => {
  it('omits the key entirely when the value is undefined', () => {
    const result = defined('stream', undefined);

    expect(result).toEqual({});
    // The point of the helper: `{ stream: undefined }` would serialize as `{}` but
    // would not type-check against `{ stream?: boolean }`.
    expect('stream' in result).toBe(false);
  });

  it('keeps every falsy value that is not undefined', () => {
    expect(defined('stream', false)).toEqual({ stream: false });
    expect(defined('count', 0)).toEqual({ count: 0 });
    expect(defined('name', '')).toEqual({ name: '' });
    expect(defined('value', null)).toEqual({ value: null });
  });
});

describe('applyPatch', () => {
  it('overwrites present keys and deletes keys the patch sets to undefined', () => {
    const base = { a: 1, b: 2, c: 3 };

    expect(applyPatch(base, { b: 20, c: undefined })).toEqual({ a: 1, b: 20 });
  });

  it('deletes the key rather than leaving an undefined behind', () => {
    // `{ ...base, ...patch }` would leave `b: undefined`, which is not the same
    // thing as `b` being absent once `exactOptionalPropertyTypes` is on.
    const result = applyPatch({ a: 1, b: 2 }, { b: undefined });

    expect('b' in result).toBe(false);
  });

  it('does not mutate the base object', () => {
    const base = { a: 1, b: 2 };

    applyPatch(base, { b: undefined, a: 9 });

    expect(base).toEqual({ a: 1, b: 2 });
  });

  it('returns an equivalent object for an empty patch', () => {
    expect(applyPatch({ a: 1 }, {})).toEqual({ a: 1 });
  });

  it('accepts a patch typed as Patch<T>', () => {
    // Type-level companion to the runtime cases: `Patch` is the only reason the
    // helper exists, so a change that broke the type would fail here.
    const patch: Patch<{ a: number; b: string }> = { a: undefined };

    expect(applyPatch({ a: 1, b: 'x' }, patch)).toEqual({ b: 'x' });
  });
});
