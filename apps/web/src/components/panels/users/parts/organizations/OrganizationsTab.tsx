import { Building2 } from 'lucide-react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/feedback';
import type { Organization } from '@lofiaistudio/shared';
import { userInitials } from '../../usersHelpers';
import { OrganizationStatusBadge } from '../shared/UserBadges';
import type { OrganizationRow } from '../../types';

/**
 * The organizations tab: a card per organization, plus the create/edit dialog.
 *
 * The card shows the fields the record really carries — name, slug, status, members
 * — and **not** the mock's description, project chips and default role: those are
 * not on `Organization`, and a field nothing reads is not a setting
 * (`docs/context/users.md`).
 */
export function OrganizationsTab({
  rows,
  busy,
  onNew,
  onEdit,
  onDelete,
  onOpenMember,
}: {
  rows: readonly OrganizationRow[];
  busy: boolean;
  onNew: () => void;
  onEdit: (organization: Organization) => void;
  onDelete: (organization: Organization) => void;
  onOpenMember: (userId: string) => void;
}) {
  return (
    <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
      {rows.map((row) => (
        <article
          key={row.organization.id}
          className="flex flex-col gap-2.5 rounded-[14px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4 transition-colors hover:border-[var(--accent)]"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-3)] text-[var(--text-1)]">
              <Building2 size={16} />
            </div>
            <div className="min-w-0 flex-1">
              <b className="block truncate text-[15px]">{row.organization.name}</b>
              <span className="block truncate text-xs text-[var(--text-2)]">{row.organization.slug}</span>
            </div>
            <OrganizationStatusBadge status={row.organization.status} />
          </div>

          <div className="flex items-center gap-1">
            {row.members.length === 0 ? (
              <span className="text-xs text-[var(--text-3)]">No members yet</span>
            ) : (
              <>
                {row.members.slice(0, 5).map((member) => (
                  <button
                    key={member.id}
                    type="button"
                    className="-mr-2 cursor-pointer rounded-full ring-2 ring-[var(--bg-1)]"
                    title={member.name}
                    onClick={() => onOpenMember(member.id)}
                  >
                    <Avatar label={userInitials(member.name)} size={28} />
                  </button>
                ))}
                {row.members.length > 5 && (
                  <span className="ml-3 text-xs text-[var(--text-2)]">+{row.members.length - 5}</span>
                )}
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[var(--text-2)]">
              {row.members.length} {row.members.length === 1 ? 'member' : 'members'} · created{' '}
              {new Date(row.organization.createdAt).toLocaleDateString()}
            </span>
            <span className="flex-1" />
            <Button variant="outline" disabled={busy} onClick={() => onEdit(row.organization)}>
              Edit
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => onDelete(row.organization)}>
              Delete
            </Button>
          </div>
        </article>
      ))}

      <button
        type="button"
        className="flex min-h-[160px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[14px] border border-dashed border-[var(--border-c)] bg-transparent text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--text-0)]"
        onClick={onNew}
      >
        <span className="text-2xl">＋</span>
        New organization
      </button>

      {rows.length === 0 && (
        <div className="md:col-span-2 xl:col-span-3">
          <EmptyState
            title="No organizations yet"
            subtitle="An organization groups accounts and gives them a shared label in the members table."
          />
        </div>
      )}
    </div>
  );
}
