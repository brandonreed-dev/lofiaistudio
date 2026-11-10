import { afterEach, describe, expect, it, vi } from 'vitest';
import { newId } from './ids.js';

/**
 * `newId()` — the v7 identifier factory.
 *
 * The properties that matter are the four a caller relies on: the shape is a canonical UUID,
 * it says it is version 7, it encodes the current time, and **ids minted in the same
 * millisecond still sort in the order they were made**. The last one is the whole reason the
 * counter exists, so it is asserted with the clock pinned — otherwise the test would pass by
 * accident on a slow machine.
 */

/** The 48-bit millisecond field, decoded back out of a v7 id. */
function timestampOf(id: string): number {
  const hex = id.replace(/-/g, '').slice(0, 12);
  return Number.parseInt(hex, 16);
}

const ORIGINAL_CRYPTO = globalThis.crypto;

afterEach(() => {
  vi.useRealTimers();
  vi.stubGlobal('crypto', ORIGINAL_CRYPTO);
});

/**
 * Every test here that mints an id pins the clock, and the instants **ascend through the file**.
 *
 * That is not tidiness. `newId` keeps a module-level logical clock that only moves forward (it is
 * how a backwards NTP step cannot emit an out-of-order id), so a test pinned *behind* an earlier
 * test's instant keeps the earlier timestamp — documented behaviour, and exactly what made this
 * suite order-dependent: the first test used to mint at the real "now", so every later
 * 2026-11-06 assertion failed. Found while adding the Craft catalogue (C-8 in
 * `docs/refactor/17-artcraft-sprint.md`).
 */
describe('newId', () => {
  it('produces a canonical, version-7, RFC 9562-variant uuid', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 10, 6, 12, 0, 0));

    const id = newId();

    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('encodes the current time in its first 48 bits', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fixed = Date.UTC(2026, 10, 6, 12, 34, 56, 789);
    vi.setSystemTime(fixed);

    expect(timestampOf(newId())).toBe(fixed);
  });

  it('sorts strictly in creation order inside a single millisecond', () => {
    // The counter, not the clock: this is the assertion that would fail for a v4 uuid, and
    // that fails for a naive v7 whose rand_a stays random.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 10, 6, 13, 0, 0));

    const ids = Array.from({ length: 500 }, () => newId());
    const sorted = [...ids].sort();

    expect(sorted).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps increasing when the clock goes backwards', () => {
    // An NTP step must not produce an out-of-order pair: the logical clock only moves on.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 10, 6, 14, 0, 0, 500));
    const first = newId();

    vi.setSystemTime(Date.UTC(2026, 10, 6, 14, 0, 0, 100));
    const second = newId();

    expect(second > first).toBe(true);
  });

  it('stays unique across a large batch', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 10, 6, 15, 0, 0));

    const ids = new Set(Array.from({ length: 5_000 }, () => newId()));

    expect(ids.size).toBe(5_000);
  });

  it('falls back to randomUUID when there is no getRandomValues', () => {
    // Two suites stub `crypto` as `{ randomUUID }` to get deterministic ids; that stub must
    // keep working, and a runtime without a CSPRNG must still get a unique value.
    vi.stubGlobal('crypto', { randomUUID: () => 'stubbed-id' });

    expect(newId()).toBe('stubbed-id');
  });
});
