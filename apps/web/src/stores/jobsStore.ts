import { create } from 'zustand';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import type { JobRunFilters, JobsTab } from '@/components/panels/jobs/types';
import { STORAGE_KEYS } from './shared';

/**
 * The Jobs panel's view state.
 *
 * Only what genuinely crosses component boundaries lives here: the active tab (the header
 * sets it, the body renders it), the three History filters (the filter bar sets them, the
 * list and its chip counts read them) and the open run (the history rows and the run
 * drawer both read and write it). Everything else — the editor's draft, the lightbox's open
 * flag, a card menu — is colocated with the one component that reads it.
 *
 * The tab is persisted, so reopening the panel returns to the view you left — the same
 * choice `tasksStore` makes for the board's layout. Filters are not: a stale search that
 * hides every run is a worse greeting than a fresh list.
 *
 * Server state (the jobs and their runs) is *not* here — that is react-query's
 * (`lib/queries/collections.ts`, `lib/queries/agentRuns.ts`).
 */
interface PersistedView {
  tab: JobsTab;
}

interface JobsState extends JobRunFilters {
  tab: JobsTab;
  /** The run whose drawer is open, or `null`. */
  selectedRunId: string | null;
  setTab: (tab: JobsTab) => void;
  setRunStatus: (status: JobRunFilters['status']) => void;
  setRunJob: (jobId: string) => void;
  setRunQuery: (query: string) => void;
  clearRunFilters: () => void;
  selectRun: (id: string | null) => void;
}

/** The four tabs, for validating a persisted value. */
const TABS: readonly JobsTab[] = ['schedule', 'event', 'manual', 'history'];

const EMPTY_FILTERS: JobRunFilters = { status: 'all', jobId: '', query: '' };

/**
 * The persisted tab, or the default.
 *
 * A value the union does not know falls back rather than being trusted: a tab nothing
 * renders would leave the panel blank on load.
 */
function readPersistedTab(): JobsTab {
  const stored = readJsonStorage<Partial<PersistedView>>(STORAGE_KEYS.jobs.view, {});
  const tab = stored.tab;
  return typeof tab === 'string' && TABS.includes(tab as JobsTab) ? (tab as JobsTab) : 'schedule';
}

export const useJobsStore = create<JobsState>((set) => ({
  ...EMPTY_FILTERS,
  tab: readPersistedTab(),
  selectedRunId: null,

  setTab: (tab) => {
    set({ tab });
    writeJsonStorage(STORAGE_KEYS.jobs.view, { tab } satisfies PersistedView);
  },
  setRunStatus: (status) => set({ status }),
  setRunJob: (jobId) => set({ jobId }),
  setRunQuery: (query) => set({ query }),
  clearRunFilters: () => set({ ...EMPTY_FILTERS }),
  selectRun: (selectedRunId) => set({ selectedRunId }),
}));
