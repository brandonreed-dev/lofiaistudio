import { useAppDialog } from '@/components/ui/dialog';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/feedback';
import { Field, SubTab } from '@/components/ui/field';
import { useEffect, useMemo, useState } from 'react';
import { Building2, Save, Trash2, UserPlus, Users, X } from 'lucide-react';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { User, Organization, OrganizationMember, OrganizationMemberRole } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

type Tab = 'members' | 'workers' | 'settings';

const ROLES: OrganizationMemberRole[] = ['owner', 'admin', 'member', 'viewer'];
const STATUSES = ['active', 'invited', 'disabled'] as const;

function roleChip(role: string): string {
  if (role === 'owner') return 'orch-chip amber';
  if (role === 'admin') return 'orch-chip blue';
  return 'orch-chip';
}

function statusChip(status: string): string {
  if (status === 'active') return 'orch-chip green';
  if (status === 'invited') return 'orch-chip purple';
  return 'orch-chip red';
}

export function UsersPanel() {
  const { pushToast } = useOrchestrationStore();
  const dialog = useAppDialog();
  const [users, setUsers] = useState<User[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('members');
  const [filter, setFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [orgName, setOrgName] = useState('');

  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<User['role']>('member');

  const [inviting, setInviting] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<User['role']>('member');

  const [newMemberEmail, setNewMemberEmail] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<OrganizationMemberRole>('member');

  const [orgSettings, setOrgSettings] = useState<{ name: string; slug: string } | null>(null);

  const loadUsers = async () => {
    try {
      const data = await api<User[]>('/api/users');
      setUsers(data);
    } catch (err) {
      console.error('loadUsers failed:', err);
      setLoadError(err instanceof Error ? err.message : 'Failed to load users');
    }
  };

  const loadOrganizations = async () => {
    try {
      const data = await api<Organization[]>('/api/organizations');
      setOrganizations(data);
      setLoadError(null);
    } catch (err) {
      console.error('loadOrganizations failed:', err);
      setLoadError(err instanceof Error ? err.message : 'Failed to load organizations');
    }
  };

  const loadMembers = async (orgId: string) => {
    try {
      const data = await api<OrganizationMember[]>(`/api/organizations/${orgId}/members`);
      setMembers(data);
    } catch (err) {
      console.error('loadMembers failed:', err);
    }
  };

  const reloadAll = () => {
    setIsLoading(true);
    void Promise.all([loadUsers(), loadOrganizations()]).finally(() => setIsLoading(false));
  };

  useEffect(() => {
    reloadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectedOrgId) {
      void loadMembers(selectedOrgId);
      const org = organizations.find((o) => o.id === selectedOrgId);
      if (org) setOrgSettings({ name: org.name, slug: org.slug });
    } else {
      setMembers([]);
    }
  }, [selectedOrgId, organizations]);

  const selectedOrg = organizations.find((o) => o.id === selectedOrgId) ?? null;

  const createOrganization = async () => {
    if (!orgName.trim()) return;
    try {
      await api('/api/organizations', {
        method: 'POST',
        body: JSON.stringify({
          name: orgName,
          slug: orgName.toLowerCase().replace(/\s+/g, '-'),
          createdBy: 'local-user',
          memberCount: 0,
          status: 'active',
        }),
      });
      setOrgName('');
      setCreatingOrg(false);
      pushToast('Organization created');
      await loadOrganizations();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to create organization');
    }
  };

  const inviteUser = async () => {
    if (!inviteEmail.trim()) return;
    try {
      await api('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          email: inviteEmail.trim(),
          name: inviteEmail.split('@')[0],
          role: inviteRole,
          status: 'invited',
          provider: 'local',
        }),
      });
      setInviteEmail('');
      setInviteRole('member');
      setInviting(false);
      pushToast('Invite sent');
      await loadUsers();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to invite user');
    }
  };

  const openEdit = (user: User) => {
    setEditingUser(user);
    setEditName(user.name);
    setEditEmail(user.email);
    setEditRole(user.role);
  };

  const saveEdit = async () => {
    if (!editingUser) return;
    try {
      await api(`/api/users/${editingUser.id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: editName, email: editEmail, role: editRole }),
      });
      setEditingUser(null);
      pushToast('User updated');
      await loadUsers();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to update user');
    }
  };

  const removeUser = async (user: User) => {
    try {
      await api(`/api/users/${user.id}`, { method: 'DELETE' });
      pushToast('User removed');
      await loadUsers();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to remove user');
    }
  };
const ensureUserByEmail = async (email: string, role: User['role'] = 'member'): Promise<string> => {
    const existing = users.find((u) => u.email.toLowerCase() === email.toLowerCase());
    if (existing) return existing.id;
    try {
      const created = await api<User>('/api/users', {
        method: 'POST',
        body: JSON.stringify({ email, name: email.split('@')[0], role, status: 'invited', provider: 'local' }),
      });
      setUsers((prev) => [created, ...prev]);
      return created.id;
    } catch (err) {
      console.warn('ensureUserByEmail create failed:', err);
      throw err;
    }
  };

  const addMember = async () => {
    if (!selectedOrgId || !newMemberEmail.trim()) return;
    try {
      const userId = await ensureUserByEmail(newMemberEmail.trim(), newMemberRole);
      await api(`/api/organizations/${selectedOrgId}/members`, {
        method: 'POST',
        body: JSON.stringify({ userId, role: newMemberRole, invitedBy: 'local-user' }),
      });
      setNewMemberEmail('');
      setNewMemberRole('member');
      pushToast('Member added');
      await Promise.all([loadMembers(selectedOrgId), loadOrganizations()]);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to add member');
    }
  };

  const removeMember = async (member: OrganizationMember) => {
    if (!selectedOrgId) return;
    try {
      await api(`/api/organizations/${selectedOrgId}/members/${member.userId}`, { method: 'DELETE' });
      pushToast('Member removed');
      await Promise.all([loadMembers(selectedOrgId), loadOrganizations()]);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to remove member');
    }
  };

  const updateMemberRole = async (member: OrganizationMember, role: OrganizationMemberRole) => {
    if (!selectedOrgId) return;
    try {
      await api(`/api/organizations/${selectedOrgId}/members/${member.userId}`, {
        method: 'PUT',
        body: JSON.stringify({ role }),
      });
      pushToast('Role updated');
      await loadMembers(selectedOrgId);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to update role');
    }
  };

  const saveOrgSettings = async () => {
    if (!selectedOrgId || !orgSettings) return;
    try {
      await api(`/api/organizations/${selectedOrgId}`, {
        method: 'PUT',
        body: JSON.stringify(orgSettings),
      });
      pushToast('Organization updated');
      await loadOrganizations();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to update organization');
    }
  };

  const deleteOrg = async () => {
    if (!selectedOrgId) return;
    const ok = await dialog.confirm({
      title: 'Delete organization',
      message: 'Delete this organization? This cannot be undone.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/organizations/${selectedOrgId}`, { method: 'DELETE' });
      pushToast('Organization deleted');
      setSelectedOrgId(null);
      await loadOrganizations();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to delete organization');
    }
  };

  const filtered = useMemo(() => {
    let list = users;
    const q = filter.toLowerCase();
    if (q) list = list.filter((u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
    if (roleFilter !== 'all') list = list.filter((u) => u.role === roleFilter);
    if (statusFilter !== 'all') list = list.filter((u) => u.status === statusFilter);
    return list;
  }, [users, filter, roleFilter, statusFilter]);

  const stats = useMemo(() => ({
    total: users.length,
    active: users.filter((u) => u.status === 'active').length,
    invited: users.filter((u) => u.status === 'invited').length,
    disabled: users.filter((u) => u.status === 'disabled').length,
    orgs: organizations.length,
  }), [users, organizations]);
return (
    <div className="orch-view">
      {dialog.dialog}
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">Users &amp; Organizations</h1>
          <p className="orch-view-subtitle">Invite team members, organize them into organizations, and manage roles.</p>
        </div>
        <div className="orch-view-actions">
          <button className="orch-btn" onClick={() => setCreatingOrg(!creatingOrg)}>
            <Building2 size={14} />New Org
          </button>
          <button className="orch-btn primary" onClick={() => { setInviting(!inviting); setTab('members'); }}>
            <UserPlus size={14} />Invite User
          </button>
        </div>
      </div>

      <div className="orch-grid" style={{ gridTemplateColumns: '280px 1fr', gap: 16, alignItems: 'flex-start' }}>
        {/* Sidebar */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="orch-card">
            <div className="orch-card-header">
              <div className="orch-card-title">Organizations</div>
            </div>
            <div className="orch-card-body" style={{ padding: 6 }}>
              <div className="orch-list">
                <button
                  className={`orch-row${selectedOrgId === null ? ' selected' : ''}`}
                  style={{ width: '100%', textAlign: 'left', border: 'none', background: 'none' }}
                  onClick={() => setSelectedOrgId(null)}
                >
                  <div className="orch-row-icon"><Users size={16} /></div>
                  <div className="orch-row-main">
                    <div className="orch-row-title">All Users</div>
                    <div className="orch-row-sub">{users.length} account{users.length === 1 ? '' : 's'}</div>
                  </div>
                </button>
                {organizations.map((org) => (
                  <button
                    key={org.id}
                    className={`orch-row${selectedOrgId === org.id ? ' selected' : ''}`}
                    style={{ width: '100%', textAlign: 'left', border: 'none', background: 'none' }}
                    onClick={() => setSelectedOrgId(org.id)}
                  >
                    <div className="orch-row-icon"><Building2 size={16} /></div>
                    <div className="orch-row-main">
                      <div className="orch-row-title">
                        {org.name}
                        <span className={org.status === 'active' ? 'orch-chip green' : org.status === 'suspended' ? 'orch-chip amber' : 'orch-chip red'}>{org.status}</span>
                      </div>
                      <div className="orch-row-sub">{org.memberCount} member{org.memberCount === 1 ? '' : 's'}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="orch-card">
            <div className="orch-card-header"><div className="orch-card-title">Stats</div></div>
            <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <StatRow label="Total users" value={stats.total} />
              <StatRow label="Active" value={stats.active} tone="green" />
              <StatRow label="Invited" value={stats.invited} tone="purple" />
              <StatRow label="Disabled" value={stats.disabled} tone="red" />
              <StatRow label="Organizations" value={stats.orgs} tone="blue" />
            </div>
          </div>
        </div>

        {/* Main */}
        <div>
          <div className="orch-subtabs">
            <SubTab active={tab === 'members'} onClick={() => setTab('members')}>
              Members <span className="count">{selectedOrg ? members.length : users.length}</span>
            </SubTab>
            {selectedOrg && <SubTab active={tab === 'workers'} onClick={() => setTab('workers')}>Workers</SubTab>}
            {selectedOrg && <SubTab active={tab === 'settings'} onClick={() => setTab('settings')}>Settings</SubTab>}
          </div>
{isLoading ? (
            <LoadingState />
          ) : loadError && users.length === 0 && organizations.length === 0 ? (
            <ErrorState title="Failed to load data" message={loadError} onRetry={reloadAll} />
          ) : (
            <>
              {!selectedOrg && (
                <div className="orch-card" style={{ marginBottom: 14 }}>
                  <div className="orch-card-header">
                    <div className="orch-card-title">All Users</div>
                    <div className="orch-card-actions">
                      {(editingUser || inviting) && (
                        <button className="orch-btn xs ghost" onClick={() => { setEditingUser(null); setInviting(false); }}><X size={12} />Close</button>
                      )}
                    </div>
                  </div>
                  <div className="orch-card-body">
                    <div className="orch-filter" style={{ marginBottom: 10 }}>
                      <input className="orch-input" placeholder="Search by name or email..." value={filter} onChange={(e) => setFilter(e.target.value)} />
                      <select className="orch-select" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
                        <option value="all">All roles</option>
                        {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                      <select className="orch-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                        <option value="all">All statuses</option>
                        {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </div>

                    {filtered.length === 0 ? (
                      <EmptyState title="No users found" subtitle="Adjust the search or invite a new user." />
                    ) : (
                      <div className="orch-list">
                        {filtered.map((user) => (
                          <div key={user.id} className="orch-row">
                            <div className="orch-row-icon">{user.name.slice(0, 2).toUpperCase()}</div>
                            <div className="orch-row-main">
                              <div className="orch-row-title">
                                {user.name}
                                <span className={roleChip(user.role)}>{user.role}</span>
                                <span className={statusChip(user.status)}>{user.status}</span>
                                {user.provider && <span className="orch-chip blue">{user.provider}</span>}
                              </div>
                              <div className="orch-row-sub">{user.email}{user.lastActive ? ` · last active ${user.lastActive}` : ''}</div>
                            </div>
                            <div className="orch-row-actions">
                              <button className="orch-btn xs" onClick={() => openEdit(user)}>Edit</button>
                              <button className="orch-btn xs ghost" style={{ color: 'var(--red)' }} onClick={() => removeUser(user)}>Remove</button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {!selectedOrg && (editingUser || inviting) && (
                <UserFormCard
                  editing={editingUser}
                  editName={editName}
                  editEmail={editEmail}
                  editRole={editRole}
                  onName={setEditName}
                  onEmail={setEditEmail}
                  onRole={setEditRole}
                  onSave={saveEdit}
                  onCancel={() => { setEditingUser(null); }}
                />
              )}

              {!selectedOrg && inviting && (
                <InviteCard
                  email={inviteEmail}
                  role={inviteRole}
                  onEmail={setInviteEmail}
                  onRole={setInviteRole}
                  onInvite={inviteUser}
                  onCancel={() => setInviting(false)}
                />
              )}
            </>
          )}
{creatingOrg && (
              <div className="orch-card" style={{ marginBottom: 14 }}>
                <div className="orch-card-header">
                  <div className="orch-card-title">Create Organization</div>
                  <button className="orch-btn xs ghost" onClick={() => setCreatingOrg(false)}><X size={12} /></button>
                </div>
                <div className="orch-card-body" style={{ display: 'flex', gap: 8 }}>
                  <input
                    className="orch-input"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="Organization name"
                    onKeyDown={(e) => { if (e.key === 'Enter') createOrganization(); }}
                  />
                  <button className="orch-btn primary" onClick={createOrganization}><Building2 size={14} />Create</button>
                </div>
              </div>
            )}

            {selectedOrg && tab === 'members' && (
              <div className="orch-card">
                <div className="orch-card-header">
                  <div className="orch-card-title">{selectedOrg.name} Members</div>
                  <span className="orch-chip blue">{members.length}</span>
                </div>
                <div className="orch-card-body">
                  <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                    <input
                      className="orch-input"
                      placeholder="Email of an existing user (or invite them)"
                      value={newMemberEmail}
                      onChange={(e) => setNewMemberEmail(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') addMember(); }}
                    />
                    <select className="orch-select" style={{ width: 140 }} value={newMemberRole} onChange={(e) => setNewMemberRole(e.target.value as OrganizationMemberRole)}>
                      {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                    <button className="orch-btn primary" onClick={addMember} disabled={!newMemberEmail.trim()}>
                      <UserPlus size={14} />Add
                    </button>
                  </div>

                  {members.length === 0 ? (
                    <EmptyState title="No members yet" subtitle="Add the first member to this organization." />
                  ) : (
                    <div className="orch-list">
                      {members.map((member) => {
                        const user = users.find((u) => u.id === member.userId);
                        const displayName = user?.name ?? member.userId;
                        const displayEmail = user?.email ?? '';
                        return (
                          <div key={member.id} className="orch-row">
                            <div className="orch-row-icon">{displayName.slice(0, 2).toUpperCase()}</div>
                            <div className="orch-row-main">
                              <div className="orch-row-title">
                                {displayName}
                                {!user && <span className="orch-chip red">pending</span>}
                                <span className={roleChip(member.role)}>{member.role}</span>
                              </div>
                              <div className="orch-row-sub">{displayEmail}{member.joinedAt ? ` · joined ${new Date(member.joinedAt).toLocaleDateString()}` : ''}</div>
                            </div>
                            <div className="orch-row-actions">
                              <select
                                className="orch-select"
                                style={{ width: 110, height: 28, padding: '2px 6px', fontSize: 12 }}
                                value={member.role}
                                onChange={(e) => updateMemberRole(member, e.target.value as OrganizationMemberRole)}
                              >
                                {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                              </select>
                              <button className="orch-btn xs ghost" style={{ color: 'var(--red)' }} onClick={() => removeMember(member)}>
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
{selectedOrg && tab === 'workers' && (
              <div className="orch-card">
                <div className="orch-card-header"><div className="orch-card-title">Workers</div></div>
                <div className="orch-card-body">
                  <EmptyState title="No workers configured" subtitle="Worker assignments, active workflows, and skill usage will surface here once invoked." />
                </div>
              </div>
            )}

            {selectedOrg && tab === 'settings' && (
              <div className="orch-card">
                <div className="orch-card-header">
                  <div className="orch-card-title">Organization Settings</div>
                  <button className="orch-btn xs ghost" style={{ color: 'var(--red)' }} onClick={deleteOrg}>
                    <Trash2 size={12} />Delete
                  </button>
                </div>
                <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <Field label="Name">
                    <input className="orch-input" value={orgSettings?.name ?? ''} onChange={(e) => setOrgSettings((s) => (s ? { ...s, name: e.target.value } : s))} />
                  </Field>
                  <Field label="Slug">
                    <input className="orch-input" value={orgSettings?.slug ?? ''} onChange={(e) => setOrgSettings((s) => (s ? { ...s, slug: e.target.value } : s))} />
                  </Field>
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button className="orch-btn primary" onClick={saveOrgSettings}><Save size={14} />Save changes</button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
  );
}
function StatRow({ label, value, tone, action }: { label: string; value: number | string; tone?: string; action?: React.ReactNode }) {
  return (
    <div className="orch-row" style={{ padding: '8px 12px', borderRadius: 6, border: '1px solid var(--border-c)' }}>
      <div className="orch-row-main">
        <div className="orch-row-sub">{label}</div>
        <div className="orch-row-title" style={{ fontSize: 16 }}>{value}</div>
      </div>
      {tone && <span className={`orch-chip ${tone}`} />}
      {action}
    </div>
  );
}

function UserFormCard({
  editing, editName, editEmail, editRole, onName, onEmail, onRole, onSave, onCancel,
}: {
  editing: User | null;
  editName: string;
  editEmail: string;
  editRole: User['role'];
  onName: (v: string) => void;
  onEmail: (v: string) => void;
  onRole: (v: User['role']) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="orch-card" style={{ marginBottom: 14 }}>
      <div className="orch-card-header">
        <div className="orch-card-title">Edit User</div>
        <button className="orch-btn xs ghost" onClick={onCancel}><X size={12} /></button>
      </div>
      <div className="orch-card-body" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <Field label="Name">
          <input className="orch-input" value={editName} onChange={(e) => onName(e.target.value)} />
        </Field>
        <Field label="Email">
          <input className="orch-input" value={editEmail} onChange={(e) => onEmail(e.target.value)} />
        </Field>
        <Field label="Role">
          <select className="orch-select" value={editRole} onChange={(e) => onRole(e.target.value as User['role'])}>
            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </Field>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
          <button className="orch-btn" onClick={onCancel}>Cancel</button>
          <button className="orch-btn primary" onClick={onSave}><Save size={14} />Save changes</button>
        </div>
      </div>
      {editing?.id && <div className="orch-card-body" style={{ paddingTop: 0 }}><span className="orch-chip blue">editing {editing.email}</span></div>}
    </div>
  );
}

function InviteCard({
  email, role, onEmail, onRole, onInvite, onCancel,
}: {
  email: string;
  role: User['role'];
  onEmail: (v: string) => void;
  onRole: (v: User['role']) => void;
  onInvite: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="orch-card" style={{ marginBottom: 14 }}>
      <div className="orch-card-header">
        <div className="orch-card-title">Invite User</div>
        <button className="orch-btn xs ghost" onClick={onCancel}><X size={12} /></button>
      </div>
      <div className="orch-card-body" style={{ display: 'grid', gridTemplateColumns: '1fr 160px auto', gap: 12, alignItems: 'flex-end' }}>
        <Field label="Email">
          <input
            className="orch-input"
            value={email}
            onChange={(e) => onEmail(e.target.value)}
            placeholder="teammate@example.com"
            onKeyDown={(e) => { if (e.key === 'Enter') onInvite(); }}
          />
        </Field>
        <Field label="Role">
          <select className="orch-select" value={role} onChange={(e) => onRole(e.target.value as User['role'])}>
            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </Field>
        <button className="orch-btn primary" onClick={onInvite} disabled={!email.trim()}><UserPlus size={14} />Send invite</button>
      </div>
    </div>
  );
}