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
    <div className="orch-view">
      <PageHeader
        title="Roles & Permissions"
        subtitle="Control what each role can access. Changes apply to members on their next session."
        actions={
          <button className="orch-btn" onClick={reset}>
            <RotateCcw size={14} />Reset defaults
          </button>
        }
      />

      <div className="orch-subtabs" style={{ marginBottom: 14 }}>
        {ROLES.map((r) => (
          <button
            key={r}
            className={`orch-subtab${role === r ? ' active' : ''}`}
            onClick={() => setRole(r)}
            style={{ textTransform: 'capitalize' }}
          >
            {r}
          </button>
        ))}
      </div>

      <div className="orch-card">
        <div className="orch-card-header">
          <div className="orch-card-title">
            <ShieldCheck size={14} />
            <span style={{ textTransform: 'capitalize' }}>{role}</span> permissions
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-2)' }}>
            {Object.values(activeRow).filter(Boolean).length} of {CAPABILITIES.length} enabled
          </div>
        </div>
        <div className="orch-card-body" style={{ fontSize: 12, color: 'var(--text-2)', borderBottom: '1px solid var(--border-c)' }}>
          {ROLE_NOTES[role]}
        </div>
        <div className="orch-card-body">
          {STRUCTURED_CAPS.map((group) => (
            <div key={group.category} style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5, color: 'var(--text-3)', marginBottom: 8 }}>
                {group.category}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {group.items.map((cap) => (
                  <label
                    key={cap}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10, padding: '6px 4px',
                      borderRadius: 6, cursor: 'pointer', fontSize: 13,
                    }}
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