import { Avatar } from '@/components/ui/avatar';
import { Select } from '@/components/ui/input';
import { describeInvitation, userInitials } from '../../usersHelpers';
import { PROVIDER_META } from '../../usersCatalog';
import { InvitationBadge, RoleBadge, StatusBadge } from '../shared/UserBadges';
import type { UserRow } from '../../types';

/**
 * The members table.
 *
 * A real `<table>` with `<th scope="col">`, and the account's **name** is the button
 * that opens the editor — the row is not a click target, so the role select, the
 * checkbox and the action buttons are siblings rather than nested inside one.
 *
 * The 2FA column the design mock shows is **Provider** here: this build has no
 * second factor, so a "2FA off" column would be a warning nobody can clear.
 */
export function MembersTable({
  rows,
  selection,
  onToggleSelected,
  onToggleAll,
  onOpen,
  onChangeRole,
  onToggleStatus,
  onRemove,
}: {
  rows: readonly UserRow[];
  selection: readonly string[];
  onToggleSelected: (userId: string) => void;
  onToggleAll: (selected: boolean) => void;
  onOpen: (row: UserRow) => void;
  onChangeRole: (row: UserRow, role: UserRow['user']['role']) => void;
  onToggleStatus: (row: UserRow) => void;
  onRemove: (row: UserRow) => void;
}) {
  const allSelected = rows.length > 0 && rows.every((row) => selection.includes(row.user.id));

  return (
    <div className="overflow-x-auto rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
      <table className="w-full min-w-[900px] border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-[var(--border-c)] bg-[var(--bg-2)] text-[11px] uppercase tracking-[0.05em] text-[var(--text-2)]">
            <th scope="col" className="w-[38px] px-4 py-2.5">
              <input
                type="checkbox"
                aria-label="Select every shown account"
                checked={allSelected}
                onChange={(event) => onToggleAll(event.target.checked)}
              />
            </th>
            <th scope="col" className="px-2 py-2.5 text-left">
              User
            </th>
            <th scope="col" className="px-2 py-2.5 text-left">
              Role
            </th>
            <th scope="col" className="px-2 py-2.5 text-left">
              Organizations
            </th>
            <th scope="col" className="px-2 py-2.5 text-left">
              Status
            </th>
            <th scope="col" className="px-2 py-2.5 text-left">
              Provider
            </th>
            <th scope="col" className="px-2 py-2.5 text-left">
              Last active
            </th>
            <th scope="col" className="px-4 py-2.5 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <MemberRow
              key={row.user.id}
              row={row}
              selected={selection.includes(row.user.id)}
              onToggleSelected={onToggleSelected}
              onOpen={onOpen}
              onChangeRole={onChangeRole}
              onToggleStatus={onToggleStatus}
              onRemove={onRemove}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One account's row. Split out so the table body stays readable. */
function MemberRow({
  row,
  selected,
  onToggleSelected,
  onOpen,
  onChangeRole,
  onToggleStatus,
  onRemove,
}: {
  row: UserRow;
  selected: boolean;
  onToggleSelected: (userId: string) => void;
  onOpen: (row: UserRow) => void;
  onChangeRole: (row: UserRow, role: UserRow['user']['role']) => void;
  onToggleStatus: (row: UserRow) => void;
  onRemove: (row: UserRow) => void;
}) {
  const { user } = row;
  return (
    <tr
      className={`border-b border-[var(--border-c)] last:border-b-0 ${user.status === 'disabled' ? 'opacity-60' : ''}`}
    >
      <td className="px-4 py-2.5">
        <input
          type="checkbox"
          aria-label={`Select ${user.name}`}
          checked={selected}
          onChange={() => onToggleSelected(user.id)}
        />
      </td>
      <td className="px-2 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar label={userInitials(user.name)} size={34} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 font-semibold">
              <button
                type="button"
                className="cursor-pointer truncate text-left hover:underline"
                onClick={() => onOpen(row)}
              >
                {user.name}
              </button>
              {row.isSelf && (
                <span className="rounded-lg bg-[var(--bg-3)] px-1.5 py-px text-[10.5px] font-semibold text-[var(--text-2)]">
                  you
                </span>
              )}
            </div>
            <div className="truncate text-xs text-[var(--text-2)]">{user.email}</div>
          </div>
        </div>
      </td>
      <td className="px-2 py-2.5">
        {row.isLastActiveAdmin ? (
          // The only admin's role is shown, not offered: the server refuses to
          // demote them, so an editable select would be a control that cannot act.
          <RoleBadge role={user.role} />
        ) : (
          <Select
            className="h-7 w-[112px] px-1.5 py-0.5 text-xs"
            aria-label={`Role for ${user.name}`}
            value={user.role}
            onChange={(event) => onChangeRole(row, event.target.value as UserRow['user']['role'])}
          >
            <option value="owner">Owner</option>
            <option value="admin">Admin</option>
            <option value="member">Member</option>
            <option value="viewer">Viewer</option>
          </Select>
        )}
      </td>
      <td className="px-2 py-2.5">
        {row.organizations.length === 0 ? (
          <span className="text-xs text-[var(--text-3)]">—</span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {row.organizations.map((organization) => (
              <span
                key={organization.id}
                className="rounded-lg border border-[var(--border-c)] px-1.5 py-px text-[11px] text-[var(--text-2)]"
              >
                {organization.name}
              </span>
            ))}
          </div>
        )}
      </td>
      <td className="px-2 py-2.5">
        <div className="flex flex-col items-start gap-1">
          <StatusBadge status={user.status} />
          {user.status === 'invited' && (
            <>
              <InvitationBadge expired={row.invitationExpired} />
              <span className="text-[11px] text-[var(--text-3)]">{describeInvitation(user)}</span>
            </>
          )}
        </div>
      </td>
      <td className="px-2 py-2.5 text-xs text-[var(--text-2)]">{user.provider ? PROVIDER_META[user.provider] : '—'}</td>
      <td className="px-2 py-2.5 text-xs text-[var(--text-2)]">
        {user.status === 'invited'
          ? 'Not yet signed in'
          : user.lastActive
            ? new Date(user.lastActive).toLocaleString()
            : '—'}
      </td>
      <td className="px-4 py-2.5">
        <div className="flex justify-end gap-1.5">
          <button
            type="button"
            className="cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-1 text-xs font-semibold transition-colors hover:bg-[var(--bg-2)]"
            onClick={() => onOpen(row)}
          >
            Edit
          </button>
          <button
            type="button"
            className="cursor-pointer rounded-md border border-transparent px-2 py-1 text-xs font-semibold transition-colors hover:bg-[var(--bg-3)] disabled:cursor-not-allowed disabled:opacity-40"
            disabled={row.isSelf}
            aria-label={`${user.status === 'disabled' ? 'Enable' : 'Disable'} ${user.name}`}
            title={row.isSelf ? 'You cannot disable your own account.' : undefined}
            onClick={() => onToggleStatus(row)}
          >
            {user.status === 'disabled' ? 'Enable' : 'Disable'}
          </button>
          <button
            type="button"
            className="cursor-pointer rounded-md border border-transparent px-2 py-1 text-xs font-semibold text-[var(--red)] transition-colors hover:bg-[var(--bg-3)] disabled:cursor-not-allowed disabled:opacity-40"
            disabled={row.isSelf || row.isLastActiveAdmin}
            title={
              row.isSelf
                ? 'You cannot remove your own account.'
                : row.isLastActiveAdmin
                  ? 'That is the last active owner or admin.'
                  : undefined
            }
            onClick={() => onRemove(row)}
          >
            Remove
          </button>
        </div>
      </td>
    </tr>
  );
}
