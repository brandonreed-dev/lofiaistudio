import { Fragment } from 'react';
import type { RoleDefinition } from '@lofiaistudio/shared';
import { ROLE_CAPABILITIES, ROLE_CAPABILITY_GROUPS } from '@lofiaistudio/shared';
import { Button } from '@/components/ui/button';
import { NON_ADMIN_ROLES, RISKY_CAPABILITIES, ROLE_META } from '../../usersCatalog';
import { enabledCount, roleMatrixOrder } from '../../rolesHelpers';

/**
 * The permission matrix: capabilities down the side, roles across the top.
 *
 * The orientation is the mock's — it makes "what does a Member get?" a column read
 * rather than a tab switch — and it is drawn from `ROLE_CAPABILITY_GROUPS`, the same
 * catalogue the server seeds and validates from, so the tab can never show a
 * capability the server would refuse to store.
 *
 * Two things are deliberately **not** offered: a *New role* button, because
 * `RoleDefinition.name` *is* the `Role` union that `requireRole` compares against,
 * and an editable Owner column, because the app's gates assume the owner holds
 * everything. Both are recorded in `docs/context/users.md`.
 */
export function RolesMatrix({
  roles,
  counts,
  busy,
  onToggle,
  onReset,
}: {
  roles: readonly RoleDefinition[];
  counts: Record<string, number>;
  busy: boolean;
  onToggle: (role: RoleDefinition, capability: string) => void;
  onReset: () => void;
}) {
  const columns = roleMatrixOrder(roles);

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-c)] px-4 py-3">
        <div className="min-w-0 flex-1">
          <b className="text-sm">Role permissions</b>
          <p className="mt-0.5 text-xs text-[var(--text-2)]">
            Tick what each role can do. A highlighted cell grants sensitive access to a non-admin role. The Owner always
            holds everything and cannot be edited.
          </p>
        </div>
        <Button variant="outline" disabled={busy} onClick={onReset}>
          Reset to recommended
        </Button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse text-[13px]">
          <thead>
            <tr className="bg-[var(--bg-2)]">
              <th
                scope="col"
                className="min-w-[230px] px-4 py-2.5 text-left text-[11px] uppercase tracking-[0.05em] text-[var(--text-2)]"
              >
                Permission
              </th>
              {columns.map((role) => (
                <th key={role.id} scope="col" className="min-w-[130px] px-3 py-2 text-center align-bottom">
                  <div className="text-[13.5px] font-semibold">{ROLE_META[role.name].label}</div>
                  <div className="text-[11px] font-normal text-[var(--text-2)]">
                    {enabledCount(role.permissions)} of {ROLE_CAPABILITIES.length} · {counts[role.name] ?? 0}{' '}
                    {(counts[role.name] ?? 0) === 1 ? 'user' : 'users'}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROLE_CAPABILITY_GROUPS.map((group) => (
              <Fragment key={group.category}>
                <tr>
                  <td
                    colSpan={columns.length + 1}
                    className="bg-[var(--bg-2)] px-4 py-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-2)]"
                  >
                    {group.category}
                  </td>
                </tr>
                {group.items.map((capability) => (
                  <tr key={capability} className="border-t border-[var(--border-c)]">
                    <th scope="row" className="px-4 py-2 text-left font-normal">
                      {capability}
                      {RISKY_CAPABILITIES[capability] && (
                        <span className="text-[11px] text-[var(--text-3)]"> · {RISKY_CAPABILITIES[capability]}</span>
                      )}
                    </th>
                    {columns.map((role) => (
                      <RoleCell
                        key={`${role.id}-${capability}`}
                        role={role}
                        capability={capability}
                        busy={busy}
                        onToggle={onToggle}
                      />
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-[var(--border-c)] px-4 py-2.5 text-[11px] text-[var(--text-3)]">
        A role can be given or taken away per account from the Members tab. Custom roles are not available: the stored
        role name is the role union the whole app compares against.
      </p>
    </div>
  );
}

/** One role's cell for one capability. */
function RoleCell({
  role,
  capability,
  busy,
  onToggle,
}: {
  role: RoleDefinition;
  capability: string;
  busy: boolean;
  onToggle: (role: RoleDefinition, capability: string) => void;
}) {
  const granted = Boolean(role.permissions[capability]);
  const locked = role.name === 'owner';
  // Sensitive access granted to a role that is not an administrator.
  const risky = granted && Boolean(RISKY_CAPABILITIES[capability]) && NON_ADMIN_ROLES.includes(role.name);

  return (
    <td
      className={`px-3 py-2 text-center ${risky ? 'bg-[rgba(245,158,11,0.12)]' : ''}`}
      title={risky ? `Sensitive: ${RISKY_CAPABILITIES[capability]}` : undefined}
    >
      <input
        type="checkbox"
        className="h-4 w-4"
        aria-label={`${capability} for ${ROLE_META[role.name].label}`}
        checked={granted}
        disabled={locked || busy}
        title={locked ? 'The Owner always holds every permission.' : undefined}
        onChange={() => onToggle(role, capability)}
      />
    </td>
  );
}
