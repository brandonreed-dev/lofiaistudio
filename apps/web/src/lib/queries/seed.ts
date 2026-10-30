import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/**
 * The `defaults/` bundle's last pass, as a read.
 *
 * The seed runs at boot and has no panel of its own, so without this the answers to "what did the
 * Studio ship?" and "why did my edit survive the last restart?" live only in an Activity row. The
 * server persists the last report, so this is one fetch of a small object — no polling and no socket.
 */

/** What happened to one entity. Mirrors `SeedOutcome` on the server. */
export type SeedOutcome = 'imported' | 'updated' | 'unchanged' | 'kept-local-edits' | 'removed-locally';

export interface SeedResult {
  kind: 'skill' | 'workflow';
  id: string;
  outcome: SeedOutcome;
}

export interface SeedBundleIssue {
  file: string;
  message: string;
}

export interface SeedReport {
  at: string;
  dir: string | null;
  results: SeedResult[];
  issues: SeedBundleIssue[];
  /** `false` when the bundle was already in step. */
  changed: boolean;
}

export interface SeedStatus {
  /** `false` when bundling is off, or there is no bundle to read. */
  enabled: boolean;
  dir: string | null;
  /** `null` until the first pass has run on this install. */
  report: SeedReport | null;
}

export const seedKeys = {
  all: ['seed'] as const,
};

/** `GET /api/seed`. The bundle only changes at boot, so a long stale time is honest. */
export function useSeedStatus() {
  return useQuery({
    queryKey: seedKeys.all,
    queryFn: () => api<SeedStatus>('/api/seed'),
    staleTime: 60_000,
  });
}

/** Human wording for an outcome, and the tone the card paints it with. */
export const SEED_OUTCOME_COPY: Record<SeedOutcome, { label: string; tone: 'ok' | 'warn' | 'muted' | 'accent' }> = {
  imported: { label: 'Imported', tone: 'accent' },
  updated: { label: 'Updated from the bundle', tone: 'accent' },
  unchanged: { label: 'In step', tone: 'muted' },
  'kept-local-edits': { label: 'Kept your edits', tone: 'warn' },
  'removed-locally': { label: 'You deleted it — left deleted', tone: 'warn' },
};
