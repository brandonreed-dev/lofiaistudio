/**
 * `newId()` — the one identifier factory in the Studio.
 *
 * Replaces the `uuid` package (23 server modules, 51 call sites) and the hand-rolled
 * generators, for two reasons that arrived together:
 *
 * - `uuid@9` carried a security advisory; deleting the dependency deletes the advisory
 *   (`docs/refactor/16-security-audit.md`, D-1/D-4), and
 * - `crypto.randomUUID()` produces a **v4** id, which is random and therefore useless for
 *   ordering. A v7 id sorts by creation time for free, which is what a store that keeps rows
 *   in insertion order can actually use.
 *
 * ## The value
 *
 * RFC 9562 UUIDv7 — 48-bit big-endian unix milliseconds, then a 12-bit counter, then 62 bits
 * of randomness, laid out in the canonical `8-4-4-4-12` shape:
 *
 * ```
 *  0                   1                   2                   3
 * |            unix_ts_ms (48 bits)          | ver=7 |  counter      |
 * | var=10xx |                     rand_b (62 bits)                  |
 * ```
 *
 * ## Monotonicity
 *
 * A plain v7 is **not** ordered inside one millisecond, because `rand_a` is random. Ids
 * minted in the same tick would sort arbitrarily, so the counter takes `rand_a` and only
 * carries into the timestamp when it overflows 12 bits. The result is strictly increasing
 * for the whole process.
 *
 * Two consequences worth knowing rather than "fixing" later:
 *
 * - the embedded timestamp can run **ahead of the wall clock** if more than 4 096 ids are
 *   minted in one millisecond — it is a logical clock, not a measurement;
 * - a clock that moves **backwards** (an NTP step) does not produce an out-of-order id: the
 *   counter keeps ticking and the previous millisecond is reused.
 *
 * ## What it is not
 *
 * **Not a sort key for existing data.** Rows written before this change hold v4 ids, which
 * sort randomly, so a collection that mixes the two cannot be ordered by `id`. Anything that
 * needs chronological order reads its own timestamp field — `createdAt`, `startedAt`,
 * `at` — and nothing in the app sorts by id.
 */

/** The 12 bits available to the same-millisecond counter. */
const MAX_COUNTER = 0xfff;

/** Last millisecond handed out, and how many ids it has already produced. */
let lastMs = 0;
let counter = 0;

/** Hex-encode 16 bytes as a canonical UUID string. */
function formatUuid(bytes: Uint8Array): string {
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * The parts of `crypto` this module uses, spelled structurally.
 *
 * `packages/shared` compiles without the DOM lib (it is consumed by both a Node server and a
 * browser bundle), so `Crypto` is not a type it can name.
 */
interface RandomSource {
  getRandomValues?: (array: Uint8Array) => Uint8Array;
  randomUUID?: () => string;
}

/**
 * A fresh, time-sortable identifier.
 *
 * Falls back to `crypto.randomUUID()` when no CSPRNG is available. That path exists for two
 * real callers: a runtime without `getRandomValues`, and a test that replaces `crypto` with a
 * stub that only implements `randomUUID` (two suites do exactly that to get deterministic
 * ids). Such an id is still unique; it is simply not sortable.
 */
export function newId(): string {
  const webcrypto = (globalThis as { crypto?: RandomSource }).crypto;

  if (typeof webcrypto?.getRandomValues !== 'function') {
    if (typeof webcrypto?.randomUUID === 'function') return webcrypto.randomUUID();
    // Last resort: no crypto at all. Unique enough for an in-memory key, and never used in a
    // build that has a global `crypto` (Node 22 and every browser do).
    return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 14)}`;
  }

  const now = Date.now();
  if (now > lastMs) {
    lastMs = now;
    counter = 0;
  } else {
    counter += 1;
    if (counter > MAX_COUNTER) {
      // 4 096 ids inside one millisecond: borrow the next one rather than wrap.
      lastMs += 1;
      counter = 0;
    }
  }

  const bytes = new Uint8Array(16);
  webcrypto.getRandomValues(bytes);

  const ms = lastMs;
  bytes[0] = Math.floor(ms / 2 ** 40) & 0xff;
  bytes[1] = Math.floor(ms / 2 ** 32) & 0xff;
  bytes[2] = Math.floor(ms / 2 ** 24) & 0xff;
  bytes[3] = Math.floor(ms / 2 ** 16) & 0xff;
  bytes[4] = Math.floor(ms / 2 ** 8) & 0xff;
  bytes[5] = ms & 0xff;

  // Version 7 in the high nibble, then the counter across the remaining 12 bits.
  bytes[6] = 0x70 | ((counter >> 8) & 0x0f);
  bytes[7] = counter & 0xff;

  // RFC 9562 variant: the two most significant bits are 10.
  bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f);

  return formatUuid(bytes);
}
