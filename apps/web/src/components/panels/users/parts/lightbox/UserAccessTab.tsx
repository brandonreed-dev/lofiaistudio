import { useMemo } from 'react';
import type { RoleDefinition, User } from '@lofiaistudio/shared';
import { ROLE_META } from '../../usersCatalog';

/**
 * The access tab — **read-only**, and it says why.
 *
 * The permissions are the ones the account's role grants. The design mock also has
 * per-account overrides and a per-account project list; `User` carries neither, and
 * nothing in the app consults an override, so a checkbox here would write a field
 * that changes no behaviour (`docs/context/users.md`).
 */
export function UserAccessTab({ user, roles }: { user: User; roles: readonly RoleDefinition[] }) {
  const granted = useMemo(() => {
    const role = roles.find((candidate) => candidate.name === user.role);
    return Object.entries(role?.permissions ?? {})
      .filter(([, value]) => value)
      .map(([capability]) => capability);
  }, [roles, user.role]);

  return (
    <div>
      <p className="mb-2 text-xs text-[var(--text-2)]">
        These come from the <b>{ROLE_META[user.role].label}</b> role. Per-account overrides and per-account project
        access are not implemented — nothing in the app would enforce them — so this list is read-only.
      </p>
      <ul className="flex flex-col gap-1 text-[13px]">
        {granted.map((capability) => (
          <li key={capability} className="rounded-md border border-[var(--border-c)] px-2.5 py-1.5">
            {capability}
          </li>
        ))}
        {granted.length === 0 && <li className="text-xs text-[var(--text-3)]">This role grants nothing.</li>}
      </ul>
    </div>
  );
}
