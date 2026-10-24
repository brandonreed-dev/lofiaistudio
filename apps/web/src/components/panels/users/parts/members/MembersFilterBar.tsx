import type { RefObject } from 'react';
import type { Organization } from '@lofiaistudio/shared';
import { Input, Select } from '@/components/ui/input';
import { ROLE_META, USER_SORTS } from '../../usersCatalog';
import type { UserFilters } from '../../types';

/**
 * The members filter bar.
 *
 * Four axes plus a sort. The filter values live in `usersStore` because the table,
 * the empty state and the counts all read them; the search input is the only thing
 * that needs a ref, so `/` can focus it from the panel's hotkey hook.
 */
export function MembersFilterBar({
  filters,
  organizations,
  visible,
  total,
  searchRef,
  onChange,
  onClear,
}: {
  filters: UserFilters;
  organizations: readonly Organization[];
  visible: number;
  total: number;
  searchRef?: RefObject<HTMLInputElement>;
  onChange: (patch: Partial<UserFilters>) => void;
  onClear: () => void;
}) {
  const filtered =
    filters.search.trim() !== '' || filters.role !== '' || filters.status !== 'all' || filters.organizationId !== '';

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <Input
        ref={searchRef}
        className="w-[260px]"
        placeholder="Search by name, email or role…"
        aria-label="Search accounts"
        value={filters.search}
        onChange={(event) => onChange({ search: event.target.value })}
      />
      <Select
        className="w-[150px]"
        aria-label="Filter by role"
        value={filters.role}
        onChange={(event) => onChange({ role: event.target.value })}
      >
        <option value="">All roles</option>
        {Object.entries(ROLE_META).map(([role, meta]) => (
          <option key={role} value={role}>
            {meta.label}
          </option>
        ))}
      </Select>
      <Select
        className="w-[150px]"
        aria-label="Filter by status"
        value={filters.status}
        onChange={(event) => onChange({ status: event.target.value as UserFilters['status'] })}
      >
        <option value="all">All statuses</option>
        <option value="active">Active</option>
        <option value="invited">Invited</option>
        <option value="disabled">Disabled</option>
      </Select>
      <Select
        className="w-[190px]"
        aria-label="Filter by organization"
        value={filters.organizationId}
        onChange={(event) => onChange({ organizationId: event.target.value })}
      >
        <option value="">All organizations</option>
        {organizations.map((organization) => (
          <option key={organization.id} value={organization.id}>
            {organization.name}
          </option>
        ))}
      </Select>
      <Select
        className="w-[170px]"
        aria-label="Sort accounts"
        value={filters.sort}
        onChange={(event) => onChange({ sort: event.target.value as UserFilters['sort'] })}
      >
        {USER_SORTS.map((sort) => (
          <option key={sort.value} value={sort.value}>
            {sort.label}
          </option>
        ))}
      </Select>
      <span className="text-xs text-[var(--text-2)]">
        {filtered ? `${visible} of ${total} shown` : `${total} account${total === 1 ? '' : 's'}`}
      </span>
      {filtered && (
        <button
          type="button"
          className="cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-1 text-xs font-semibold transition-colors hover:bg-[var(--bg-2)]"
          onClick={onClear}
        >
          Clear
        </button>
      )}
    </div>
  );
}
