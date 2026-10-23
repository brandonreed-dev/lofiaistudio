import { create } from 'zustand';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import type { ServerFilters, ServersTab } from '@/components/panels/servers/types';
import { STORAGE_KEYS } from './shared';

/**
 * The Servers panel's view state.
 *
 * Only what genuinely crosses component boundaries lives here: the tab the strip sets, the
 * three filter axes the filter bar and the grid both read, and the service the lightbox is
 * open on. Everything else — a row's in-flight action, an endpoint's test result, the log
 * tail — is colocated with the component that reads it.
 *
 * The panel's *data* is not here: runtimes, process state, transitions and logs are server
 * state and live in the query cache (`lib/queries/runtimes.ts`).
 */

const TABS: readonly ServersTab[] = ['runtimes', 'dependencies', 'activity'];
const STATUS_FILTERS: readonly ServerFilters['status'][] = ['all', 'online', 'offline', 'attention'];
const KIND_FILTERS: readonly ServerFilters['kind'][] = ['all', 'built-in', 'external'];

interface PersistedView {
  tab: ServersTab;
  filters: ServerFilters;
}

interface ServersState {
  tab: ServersTab;
  filters: ServerFilters;
  /** The service whose lightbox is open, or `null`. */
  openService: string | null;
  setTab: (tab: ServersTab) => void;
  setFilters: (patch: Partial<ServerFilters>) => void;
  resetFilters: () => void;
  setOpenService: (service: string | null) => void;
}

export const DEFAULT_SERVER_FILTERS: ServerFilters = { status: 'all', kind: 'all', search: '' };

/**
 * The persisted view, or the defaults.
 *
 * A stored value the union does not know falls back rather than being trusted: a tab
 * nothing renders would leave the panel blank on load, and an unknown status filter would
 * hide every row.
 */
function readPersistedView(): PersistedView {
  const stored = readJsonStorage<Partial<PersistedView>>(STORAGE_KEYS.servers.view, {});
  const tab = TABS.includes(stored.tab as ServersTab) ? (stored.tab as ServersTab) : 'runtimes';
  const filters = stored.filters ?? DEFAULT_SERVER_FILTERS;
  return {
    tab,
    filters: {
      status: STATUS_FILTERS.includes(filters.status) ? filters.status : 'all',
      kind: KIND_FILTERS.includes(filters.kind) ? filters.kind : 'all',
      search: typeof filters.search === 'string' ? filters.search : '',
    },
  };
}

function persist(state: { tab: ServersTab; filters: ServerFilters }): void {
  writeJsonStorage(STORAGE_KEYS.servers.view, { tab: state.tab, filters: state.filters } satisfies PersistedView);
}

const initial = readPersistedView();

export const useServersStore = create<ServersState>((set, get) => ({
  tab: initial.tab,
  filters: initial.filters,
  openService: null,

  setTab: (tab) => {
    set({ tab });
    persist({ tab, filters: get().filters });
  },

  setFilters: (patch) => {
    const filters = { ...get().filters, ...patch };
    set({ filters });
    persist({ tab: get().tab, filters });
  },

  resetFilters: () => {
    set({ filters: DEFAULT_SERVER_FILTERS });
    persist({ tab: get().tab, filters: DEFAULT_SERVER_FILTERS });
  },

  setOpenService: (openService) => set({ openService }),
}));
