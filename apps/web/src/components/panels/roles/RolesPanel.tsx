import { PageHeader } from '@/components/ui/feedback';
import { useState } from 'react';
import { ShieldCheck, RotateCcw } from 'lucide-react';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { Role } from '@lofiaistudio/shared';

/** Local alias for readability; the union itself lives in `@lofiaistudio/shared`. */
type RoleName = Role;

const ROLES: RoleName[] = ['owner', 'admin', 'member', 'viewer'];

const ROLE_NOTES: Record<RoleName, string> = {
  owner: 'Full control, including user and license management.',
  admin: 'Everything except owner-only account settings.',
  member: 'Use local/cloud models, run workflows, and manage their work.',
  viewer: 'Read-only access to shared resources.',
};

const STRUCTURED_CAPS: { category: string; items: string[] }[] = [
  { category: 'Model Access', items: ['Local inference', 'Cloud inference', 'Model management'] },
  { category: 'Automation', items: ['Create agents', 'Create workflows', 'Run workflows', 'Manage skills'] },
  { category: 'Workspace', items: ['Manage projects', 'View activity', 'Manage integrations', 'Manage settings'] },
  { category: 'Administration', items: ['Manage users', 'Manage license'] },
];

const CAPABILITIES = STRUCTURED_CAPS.flatMap((c) => c.items);

const DEFAULT_PERMS: Record<RoleName, string[]> = {
  owner: [...CAPABILITIES],
  admin: [...CAPABILITIES],
  member: ['Local inference', 'Cloud inference', 'Run workflows', 'Manage projects', 'View activity'],
  viewer: [],
};

function buildDefaultMatrix(): Record<RoleName, Record<string, boolean>> {
  const matrix = {} as Record<RoleName, Record<string, boolean>>;
  for (const role of ROLES) {
    matrix[role] = {};
    for (const cap of CAPABILITIES) {
      matrix[role][cap] = DEFAULT_PERMS[role].includes(cap);
    }
  }
  return matrix;
}

export function RolesPanel() {
  const { pushToast } = useOrchestrationStore();
  const [perms, setPerms] = useState(buildDefaultMatrix);
  const [role, setRole] = useState<RoleName>('member');

  // A selected role's permissions are shown in the matrix; when the role
  // changes the same toggle-to-state model is reused (no departures).
  const activeRow = perms[role];

  const toggle = (roleToEdit: RoleName, cap: string) => {
    setPerms((prev) => {
      const next = {
        ...prev,
        [roleToEdit]: { ...prev[roleToEdit], [cap]: !prev[roleToEdit][cap] },
      };
      return next;
    });
    const granted = !activeRow[cap];
    pushToast(`${granted ? 'Granted' : 'Revoked'} "${cap}" for ${roleToEdit}`);
  };

  const reset = () => {
    setPerms(buildDefaultMatrix());
    pushToast('Role permissions reset to defaults');
  };

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <PageHeader
        title="Roles & Permissions"
        subtitle="Control what each role can access. Changes apply to members on their next session."
        actions={
          <button className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors" onClick={reset}>
            <RotateCcw size={14} />Reset defaults
          </button>
        }
      />

      <div className="mb-3.5 flex gap-0.5 border-b border-[var(--border-c)]">
        {ROLES.map((r) => (
          <button
            key={r}
            className={`-mb-px flex cursor-pointer items-center gap-[7px] whitespace-nowrap border-0 border-b-2 bg-transparent px-3.5 py-2.5 text-[13px] font-medium transition-colors hover:text-[var(--text-0)]${role === r ? ' border-[var(--accent)] text-[var(--text-0)]' : ' border-transparent text-[var(--text-2)]'} capitalize`}
            onClick={() => setRole(r)}
          >
            {r}
          </button>
        ))}
      </div>

      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
        <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
            <ShieldCheck size={14} />
            <span className="capitalize">{role}</span> permissions
          </div>
          <div className="text-xs text-[var(--text-2)]">
            {Object.values(activeRow).filter(Boolean).length} of {CAPABILITIES.length} enabled
          </div>
        </div>
        <div className="border-b border-[var(--border-c)] p-4 text-xs text-[var(--text-2)]">
          {ROLE_NOTES[role]}
        </div>
        <div className="p-4">
          {STRUCTURED_CAPS.map((group) => (
            <div key={group.category} className="mb-4">
              <div className="mb-2 text-[11px] font-bold uppercase tracking-[0.5px] text-[var(--text-3)]">
                {group.category}
              </div>
              <div className="flex flex-col">
                {group.items.map((cap) => (
                  <label
                    key={cap}
                    className="flex cursor-pointer items-center gap-2.5 rounded-md px-1 py-1.5 text-[13px]"
                  >
                    <input
                      type="checkbox"
                      checked={!!activeRow[cap]}
                      onChange={() => toggle(role, cap)}
                    />
                    {cap}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}