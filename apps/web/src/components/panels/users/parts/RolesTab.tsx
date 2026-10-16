import { useCallback, useEffect, useState } from 'react';
import { RotateCcw, ShieldCheck } from 'lucide-react';
import type { RoleDefinition } from '@lofiaistudio/shared';
import { ROLE_CAPABILITY_GROUPS, ROLE_CAPABILITIES } from '@lofiaistudio/shared';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { api } from '@/lib/api';
import { enabledCount, initialRoleId, selectedRole, toggleCapability } from '../rolesHelpers';

/**
 * Roles & permissions — the Roles tab of the Users panel.
 *
 * This is the Roles panel folded in: the same matrix, but backed by the `roles`
 * collection instead of `useState`. The prototype it replaces reset to defaults
 * on every navigation, so a permission change could not survive a page load.
 *
 * The matrix is derived from `ROLE_CAPABILITY_GROUPS` (shared with the server's
 * seed and validator), so the tab can never render a capability the server would
 * refuse to store.
 */
export function RolesTab() {
  const { pushToast } = useOrchestrationStore();
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<RoleDefinition[]>('/api/roles');
      setRoles(data);
      setSelectedId((current) => current ?? initialRoleId(data) ?? null);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load roles');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const role = selectedRole(roles, selectedId);

  const toggle = async (capability: string) => {
    if (!role) return;
    const granted = !role.permissions[capability];
    const permissions = toggleCapability(role.permissions, capability);
    // Optimistic: the checkbox must respond immediately; the row is replaced by
    // the server's answer, or rolled back from the reload when the write fails.
    setRoles((previous) => previous.map((row) => (row.id === role.id ? { ...row, permissions } : row)));
    try {
      const updated = await api<RoleDefinition>(`/api/roles/${role.id}`, {
        method: 'PUT',
        body: JSON.stringify({ permissions }),
      });
      setRoles((previous) => previous.map((row) => (row.id === updated.id ? updated : row)));
      pushToast(`${granted ? 'Granted' : 'Revoked'} "${capability}" for ${role.name}`);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to save the permission');
      await load();
    }
  };

  const reset = async () => {
    try {
      const data = await api<RoleDefinition[]>('/api/roles/reset', { method: 'POST' });
      setRoles(data);
      pushToast('Role permissions reset to defaults');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to reset the permissions');
    }
  };

  if (isLoading) return <LoadingState />;
  if (loadError) return <ErrorState title="Failed to load roles" message={loadError} onRetry={load} />;
  if (roles.length === 0) {
    return (
      <EmptyState title="No roles defined" subtitle="A fresh install seeds the four built-in roles on first read." />
    );
  }

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
          <ShieldCheck size={14} />
          Role permissions
        </div>
        <button
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold text-[var(--text-0)] transition-colors"
          onClick={reset}
        >
          <RotateCcw size={12} />
          Reset defaults
        </button>
      </div>
      <RoleTabs roles={roles} activeId={role?.id} onSelect={setSelectedId} />
      {role && <RoleMatrix role={role} onToggle={toggle} />}
    </div>
  );
}

/** One tab per stored role, each showing how many capabilities it grants. */
function RoleTabs({
  roles,
  activeId,
  onSelect,
}: {
  roles: readonly RoleDefinition[];
  activeId: string | undefined;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="flex gap-0.5 border-b border-[var(--border-c)] px-2">
      {roles.map((entry) => (
        <button
          key={entry.id}
          className={`-mb-px flex cursor-pointer items-center gap-[7px] whitespace-nowrap border-0 border-b-2 bg-transparent px-3.5 py-2.5 text-[13px] font-medium capitalize transition-colors hover:text-[var(--text-0)]${
            activeId === entry.id
              ? ' border-[var(--accent)] text-[var(--text-0)]'
              : ' border-transparent text-[var(--text-2)]'
          }`}
          onClick={() => onSelect(entry.id)}
        >
          {entry.name}
          <span className="rounded-lg bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {enabledCount(entry.permissions)}
          </span>
        </button>
      ))}
    </div>
  );
}

/** The grouped capability checkboxes for the selected role. */
function RoleMatrix({ role, onToggle }: { role: RoleDefinition; onToggle: (capability: string) => void }) {
  return (
    <>
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3">
        <span className="text-xs text-[var(--text-2)]">{role.description}</span>
        <span className="shrink-0 text-xs text-[var(--text-2)]">
          {enabledCount(role.permissions)} of {ROLE_CAPABILITIES.length} enabled
        </span>
      </div>
      <div className="p-4">
        {ROLE_CAPABILITY_GROUPS.map((group) => (
          <div key={group.category} className="mb-4 last:mb-0">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-[0.5px] text-[var(--text-3)]">
              {group.category}
            </div>
            <div className="flex flex-col">
              {group.items.map((capability) => (
                <label
                  key={capability}
                  className="flex cursor-pointer items-center gap-2.5 rounded-md px-1 py-1.5 text-[13px]"
                >
                  <input
                    type="checkbox"
                    checked={!!role.permissions[capability]}
                    onChange={() => onToggle(capability)}
                  />
                  {capability}
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
