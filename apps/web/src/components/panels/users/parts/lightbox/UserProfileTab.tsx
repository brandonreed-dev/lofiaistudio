import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import type { Organization, OrganizationMember, Role, User } from '@lofiaistudio/shared';
import { ROLE_META } from '../../usersCatalog';
import type { UserDraft } from '../../types';

/**
 * The profile tab — the only writable surface in the editor.
 *
 * Membership is a **separate record** (`organizationMembers`), so the organization
 * chips are saved alongside the profile patch rather than as a field of it; the root
 * turns the difference into adds and removes (`membershipPlan`).
 *
 * The role select is disabled for the last active admin and the status select for
 * your own account, because the server refuses those writes — a control that cannot
 * act is not rendered as though it could.
 */
export function UserProfileTab({
  user,
  draft,
  organizations,
  memberships,
  isSelf,
  isLastActiveAdmin,
  onChange,
}: {
  user: User;
  draft: UserDraft;
  organizations: readonly Organization[];
  memberships: readonly OrganizationMember[];
  isSelf: boolean;
  isLastActiveAdmin: boolean;
  onChange: (patch: Partial<UserDraft>) => void;
}) {
  const count = memberships.filter((member) => member.userId === user.id).length;

  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Display name">
          <Input value={draft.name} onChange={(event) => onChange({ name: event.target.value })} />
        </Field>
        <Field label="Email">
          <Input value={draft.email} onChange={(event) => onChange({ email: event.target.value })} />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Role" hint={ROLE_META[draft.role].note}>
          <Select
            value={draft.role}
            disabled={isLastActiveAdmin}
            title={isLastActiveAdmin ? 'That is the last active owner or admin.' : undefined}
            onChange={(event) => onChange({ role: event.target.value as Role })}
          >
            {Object.entries(ROLE_META).map(([role, meta]) => (
              <option key={role} value={role}>
                {meta.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Status">
          <Select
            value={draft.status}
            disabled={isSelf}
            title={isSelf ? 'You cannot disable your own account.' : undefined}
            onChange={(event) => onChange({ status: event.target.value as User['status'] })}
          >
            <option value="active">Active</option>
            <option value="invited">Invited</option>
            <option value="disabled">Disabled</option>
          </Select>
        </Field>
      </div>

      <Field label="Organizations" hint="Membership is a separate record, so this is saved alongside the profile.">
        <div className="flex flex-wrap gap-1.5">
          {organizations.length === 0 && <span className="text-xs text-[var(--text-3)]">No organizations yet.</span>}
          {organizations.map((organization) => {
            const on = draft.organizationIds.includes(organization.id);
            return (
              <button
                key={organization.id}
                type="button"
                aria-pressed={on}
                className={`cursor-pointer rounded-lg border px-2 py-1 text-xs font-semibold transition-colors ${
                  on
                    ? 'border-[var(--accent)] bg-[rgba(124,92,255,0.12)] text-[var(--accent)]'
                    : 'border-[var(--border-c)] text-[var(--text-2)]'
                }`}
                onClick={() =>
                  onChange({
                    organizationIds: on
                      ? draft.organizationIds.filter((id) => id !== organization.id)
                      : [...draft.organizationIds, organization.id],
                  })
                }
              >
                {on ? '✓ ' : ''}
                {organization.name}
              </button>
            );
          })}
        </div>
      </Field>

      <p className="text-xs text-[var(--text-3)]">
        {count} membership{count === 1 ? '' : 's'} stored. Two-factor sign-in is not implemented, so there is no toggle
        here.
      </p>
    </div>
  );
}
