import { useMemo } from 'react';
import type { RefObject } from 'react';
import { EmptyState } from '@/components/ui/feedback';
import { useUsersStore } from '@/stores/usersStore';
import { filterUsers, planBulk, sortUsers } from '../../usersHelpers';
import { MembersFilterBar } from './MembersFilterBar';
import { MembersTable } from './MembersTable';
import { MembersBulkBar } from './MembersBulkBar';
import type { Organization, UserRow } from '../../types';
import type { useUserActions } from '../../hooks/useUserActions';

/**
 * The members tab: the filter bar, the table and the bulk bar over one derived list.
 *
 * The list is derived **once** here — the filter, the sort and the bulk plan all read
 * the same rows — so the counts beside the filters, the rows on screen and the
 * accounts a bulk action may touch cannot disagree.
 */
export function MembersTab({
  rows,
  organizations,
  actions,
  searchRef,
  onOpen,
  onRemove,
  onBulkRemove,
}: {
  rows: readonly UserRow[];
  organizations: readonly Organization[];
  actions: ReturnType<typeof useUserActions>;
  searchRef: RefObject<HTMLInputElement>;
  onOpen: (row: UserRow) => void;
  onRemove: (row: UserRow) => void;
  onBulkRemove: (rows: readonly UserRow[]) => void;
}) {
  const filters = useUsersStore((state) => state);
  const visible = useMemo(() => sortUsers(filterUsers(rows, filters), filters.sort), [rows, filters]);
  const selected = useMemo(
    () => rows.filter((row) => filters.selection.includes(row.user.id)),
    [rows, filters.selection],
  );
  const plan = useMemo(() => planBulk(selected), [selected]);

  return (
    <>
      <MembersFilterBar
        filters={filters}
        organizations={organizations}
        visible={visible.length}
        total={rows.length}
        searchRef={searchRef}
        onChange={(patch) => {
          if (patch.search !== undefined) filters.setSearch(patch.search);
          if (patch.role !== undefined) filters.setRole(patch.role);
          if (patch.status !== undefined) filters.setStatus(patch.status);
          if (patch.organizationId !== undefined) filters.setOrganization(patch.organizationId);
          if (patch.sort !== undefined) filters.setSort(patch.sort);
        }}
        onClear={() => filters.clearFilters()}
      />

      {visible.length === 0 ? (
        <EmptyState
          title={rows.length === 0 ? 'No accounts yet' : 'No accounts match these filters'}
          subtitle={
            rows.length === 0
              ? 'Invite somebody, or create the first account from the sign-in page.'
              : 'Clear the filters to see everyone.'
          }
        />
      ) : (
        <MembersTable
          rows={visible}
          selection={filters.selection}
          onToggleSelected={(userId) => filters.toggleSelected(userId)}
          onToggleAll={(selectedAll) => filters.setSelection(selectedAll ? visible.map((row) => row.user.id) : [])}
          onOpen={onOpen}
          onChangeRole={(row, role) => void actions.setRole(row.user, role)}
          onToggleStatus={(row) =>
            void actions.setStatus(row.user, row.user.status === 'disabled' ? 'active' : 'disabled')
          }
          onRemove={onRemove}
        />
      )}

      <MembersBulkBar
        selected={plan.allowed}
        blocked={plan.blocked}
        organizations={organizations}
        busy={actions.busy}
        onChangeRole={(role) => void actions.bulk(plan.allowed, (user) => actions.setRole(user, role), 'Updated')}
        onAddToOrganization={(organizationId) => void actions.addToOrganization(plan.allowed, organizationId)}
        onDisable={() => void actions.bulk(plan.allowed, (user) => actions.setStatus(user, 'disabled'), 'Disabled')}
        onRemove={() => onBulkRemove(plan.allowed)}
        onClear={() => filters.setSelection([])}
      />
    </>
  );
}
