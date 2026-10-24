/**
 * The formatting and delta rules the run-measuring panels share.
 *
 * These began in the Agents panel's `agentHelpers`, and the Skills panel needs the same three
 * — a measured duration, a compact count, and a percentage change that refuses to invent a
 * baseline. Moving them out rather than copying them is the `lib/windowRange.ts` call:
 * `agentHelpers` re-exports them, so that panel's call sites and tests are unchanged.
 */

/** `0.8s` / `12s` / `4m 12s`, for a measured run duration. */
export function formatRunDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

/** Compact count (`1.2k`, `3.4M`), matching the Dashboard's formatting. */
export function formatCount(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(Math.round(value));
}

/**
 * A percentage change, or `null` when the previous window has no baseline.
 *
 * `null` rather than `Infinity`: a figure that went from nothing to something has no
 * percentage, and `DeltaBadge` renders `null` as `—` instead of `∞`.
 */
export function percentDelta(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}
