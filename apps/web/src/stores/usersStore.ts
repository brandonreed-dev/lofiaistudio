import { create } from 'zustand';
import type { UserFilters, UserSort, AuditFilters } from '@/components/panels/users/types';

/**
 * The Users panel's view state.
 *
 * Only what crosses component boundaries lives here: the members filter axes (the
 * filter bar sets them; the table, the facet counts and the empty state all read
 * them), the bulk selection (the toolbar writes it; the table rows read it) and the
 * audit log's family + search.
 *
 * **Nothing is persisted**, deliberately. The active tab is URL state already — it
 * has to be, so `/roles` can deep-link to the Roles tab — and the filters are not:
 * a stale search that hides every account is a worse greeting than the full list.
 * That is why there is no `STORAGE_KEYS.users` entry: a key nothing reads is a
 * stored intention, not a setting.
 *
 * Server state (the accounts, organizations, memberships, roles and sessions) is
 * *not* here — that is react-query's.
 */

interface UsersState extends UserFilters {
  /** User ids ticked in the table, for the bulk actions. */
  selection: string[];
  /** The audit log's filter axes. */
  audit: AuditFilters;
  setSearch: (search: string) => void;
  setRole: (role: string) => void;
  setStatus: (status: UserFilters['status']) => void;
  setOrganization: (organizationId: string) => void;
  setSort: (sort: UserSort) => void;
  clearFilters: () => void;
  toggleSelected: (userId: string) => void;
  setSelection: (userIds: string[]) => void;
  setAuditFamily: (family: AuditFilters['family']) => void;
  setAuditSearch: (search: string) => void;
}

const EMPTY_FILTERS: UserFilters = {
  search: '',
  role: '',
  status: 'all',
  organizationId: '',
  sort: 'name',
};

const EMPTY_AUDIT: AuditFilters = { family: 'all', search: '' };

export const useUsersStore = create<UsersState>((set) => ({
  ...EMPTY_FILTERS,
  selection: [],
  audit: EMPTY_AUDIT,

  /**
   * Every filter setter clears the selection.
   *
   * A bulk action must never reach an account that is no longer on screen, and
   * after a filter change the visible set is a different one — the rule the Skills
   * panel's `setTab` follows.
   */
  setSearch: (search) => set({ search, selection: [] }),
  setRole: (role) => set({ role, selection: [] }),
  setStatus: (status) => set({ status, selection: [] }),
  setOrganization: (organizationId) => set({ organizationId, selection: [] }),
  setSort: (sort) => set({ sort }),
  clearFilters: () => set({ ...EMPTY_FILTERS, selection: [] }),

  toggleSelected: (userId) =>
    set((state) => ({
      selection: state.selection.includes(userId)
        ? state.selection.filter((id) => id !== userId)
        : [...state.selection, userId],
    })),
  setSelection: (selection) => set({ selection }),

  setAuditFamily: (family) => set((state) => ({ audit: { ...state.audit, family } })),
  setAuditSearch: (search) => set((state) => ({ audit: { ...state.audit, search } })),
}));
