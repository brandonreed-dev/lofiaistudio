// ============================================
// Judge & Jury room limits
// ============================================
//
// Shared so the UI sliders and the server-side enforcement can never drift
// apart: the client clamps what it sends, the server clamps what it accepts.

/** Review cycles (Judge decision rounds) when the room does not specify one. */
export const DEFAULT_MAX_ROUNDS = 3;
/** Total agent messages (judge + jury) when the room does not specify one. */
export const DEFAULT_MAX_TURNS = 12;

export const MIN_MAX_ROUNDS = 1;
export const MAX_MAX_ROUNDS = 10;
export const MIN_MAX_TURNS = 1;
export const MAX_MAX_TURNS = 50;

/** Clamps a Judge-review-cycle budget to `MIN_MAX_ROUNDS..MAX_MAX_ROUNDS`. */
export function clampMaxRounds(value: unknown): number {
  const n =
    typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : DEFAULT_MAX_ROUNDS;
  return Math.max(MIN_MAX_ROUNDS, Math.min(n, MAX_MAX_ROUNDS));
}

/** Clamps a total-message budget to `MIN_MAX_TURNS..MAX_MAX_TURNS`. */
export function clampMaxTurns(value: unknown): number {
  const n =
    typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : DEFAULT_MAX_TURNS;
  return Math.max(MIN_MAX_TURNS, Math.min(n, MAX_MAX_TURNS));
}
