import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAX_ROUNDS,
  DEFAULT_MAX_TURNS,
  MAX_MAX_ROUNDS,
  MAX_MAX_TURNS,
  MIN_MAX_ROUNDS,
  MIN_MAX_TURNS,
  clampMaxRounds,
  clampMaxTurns,
} from './groupChatLimits.js';

/**
 * Tests for the Judge & Jury budgets.
 *
 * These constants are shared so the UI sliders and the server-side enforcement
 * cannot drift: the client clamps what it sends, the server clamps what it
 * accepts. The clamping is therefore load-bearing on the *untrusted* path — the
 * server calls it on whatever the client sent — so the non-number cases matter as
 * much as the in-range ones.
 */
describe('clampMaxRounds', () => {
  it('passes through a value inside the range', () => {
    expect(clampMaxRounds(MIN_MAX_ROUNDS)).toBe(MIN_MAX_ROUNDS);
    expect(clampMaxRounds(5)).toBe(5);
    expect(clampMaxRounds(MAX_MAX_ROUNDS)).toBe(MAX_MAX_ROUNDS);
  });

  it('clamps to the shared bounds', () => {
    expect(clampMaxRounds(0)).toBe(MIN_MAX_ROUNDS);
    expect(clampMaxRounds(-100)).toBe(MIN_MAX_ROUNDS);
    expect(clampMaxRounds(MAX_MAX_ROUNDS + 1)).toBe(MAX_MAX_ROUNDS);
    expect(clampMaxRounds(9999)).toBe(MAX_MAX_ROUNDS);
  });

  it('floors a fractional value rather than rounding it', () => {
    expect(clampMaxRounds(4.9)).toBe(4);
    expect(clampMaxRounds(1.5)).toBe(1);
  });

  it('falls back to the default for anything that is not a finite number', () => {
    for (const value of [undefined, null, '4', NaN, Infinity, -Infinity, {}, [], true]) {
      expect(clampMaxRounds(value)).toBe(DEFAULT_MAX_ROUNDS);
    }
  });
});

describe('clampMaxTurns', () => {
  it('passes through a value inside the range', () => {
    expect(clampMaxTurns(MIN_MAX_TURNS)).toBe(MIN_MAX_TURNS);
    expect(clampMaxTurns(25)).toBe(25);
    expect(clampMaxTurns(MAX_MAX_TURNS)).toBe(MAX_MAX_TURNS);
  });

  it('clamps to the shared bounds', () => {
    expect(clampMaxTurns(0)).toBe(MIN_MAX_TURNS);
    expect(clampMaxTurns(MAX_MAX_TURNS + 1)).toBe(MAX_MAX_TURNS);
  });

  it('floors a fractional value rather than rounding it', () => {
    expect(clampMaxTurns(12.9)).toBe(12);
  });

  it('falls back to the default for anything that is not a finite number', () => {
    for (const value of [undefined, null, '12', NaN, Infinity, -Infinity, {}, [], true]) {
      expect(clampMaxTurns(value)).toBe(DEFAULT_MAX_TURNS);
    }
  });
});

describe('the shared bounds', () => {
  it('are ordered and contain the defaults', () => {
    // A default outside its own range would be silently clamped on every read,
    // which is the kind of drift these constants exist to prevent.
    expect(MIN_MAX_ROUNDS).toBeLessThan(MAX_MAX_ROUNDS);
    expect(MIN_MAX_TURNS).toBeLessThan(MAX_MAX_TURNS);
    expect(DEFAULT_MAX_ROUNDS).toBeGreaterThanOrEqual(MIN_MAX_ROUNDS);
    expect(DEFAULT_MAX_ROUNDS).toBeLessThanOrEqual(MAX_MAX_ROUNDS);
    expect(DEFAULT_MAX_TURNS).toBeGreaterThanOrEqual(MIN_MAX_TURNS);
    expect(DEFAULT_MAX_TURNS).toBeLessThanOrEqual(MAX_MAX_TURNS);
  });
});
