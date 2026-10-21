/**
 * Human-friendly relative time for message timestamps.
 * Single shared implementation (previously duplicated in ChatMessage and
 * GroupChatPanel). Uses the richer scale: <1m, <1h, <24h, <7d, then full date.
 */
export function formatTime(date: Date): string {
  const d = new Date(date);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/**
 * Compact duration (`820ms`, `1.8s`, `2m 4s`).
 *
 * Moved here from the Workflows editor when the Dashboard needed the same
 * formatting — the same reason `lib/keyboard.ts` and `workflowFormat.ts` moved.
 * `workflowEditorHelpers` re-exports it so its call sites did not change.
 */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

/** Elapsed milliseconds between two ISO timestamps, or null when incomplete. */
export function durationBetween(startIso: string, endIso?: string): number | null {
  if (!endIso) return null;
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.max(0, end - start);
}
