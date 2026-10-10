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

const CHIP = 'inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold';
const CHIP_AMBER = `${CHIP} border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)]`;
const CHIP_BLUE = `${CHIP} border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)]`;
const CHIP_GREEN = `${CHIP} border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]`;
const CHIP_PURPLE = `${CHIP} border-[rgba(124,92,255,0.2)] bg-[rgba(124,92,255,0.12)] text-[var(--accent)]`;
const CHIP_RED = `${CHIP} border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] text-[var(--red)]`;
const CHIP_NEUTRAL = `${CHIP} border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]`;

function roleChip(role: string): string {
  if (role === 'owner') return CHIP_AMBER;
  if (role === 'admin') return CHIP_BLUE;
  return CHIP_NEUTRAL;
}

function statusChip(status: string): string {
  if (status === 'active') return CHIP_GREEN;
  if (status === 'invited') return CHIP_PURPLE;
  return CHIP_RED;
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

  const stats = useMemo(
    () => ({
      total: users.length,
      active: users.filter((u) => u.status === 'active').length,
      invited: users.filter((u) => u.status === 'invited').length,
      disabled: users.filter((u) => u.status === 'disabled').length,
      orgs: organizations.length,
    }),
    [users, organizations],
  );
  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      {dialog.dialog}
      <div className="mb-[22px] flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">Users &amp; Organizations</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            Invite team members, organize them into organizations, and manage roles.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
            onClick={() => setCreatingOrg(!creatingOrg)}
          >
            <Building2 size={14} />
            New Org
          </button>
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={() => {
              setInviting(!inviting);
              setTab('members');
            }}
          >
            <UserPlus size={14} />
            Invite User
          </button>
        </div>
      </div>

      <div className="grid grid-cols-[280px_1fr] items-start gap-4">
        {/* Sidebar */}
        <div className="flex flex-col gap-3.5">
          <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
            <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
              <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
                Organizations
              </div>
            </div>
            <div className="p-1.5">
              <div className="flex flex-col">
                <button
                  className={`flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-2)]${selectedOrgId === null ? ' bg-[var(--bg-2)]' : ''}`}
                  onClick={() => setSelectedOrgId(null)}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)] [&>svg]:h-4 [&>svg]:w-4">
                    <Users size={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[13.5px] font-semibold">All Users</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                      {users.length} account{users.length === 1 ? '' : 's'}
                    </div>
                  </div>
                </button>
                {organizations.map((org) => (
                  <button
                    key={org.id}
                    className={`flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-2)]${selectedOrgId === org.id ? ' bg-[var(--bg-2)]' : ''}`}
                    onClick={() => setSelectedOrgId(org.id)}
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)] [&>svg]:h-4 [&>svg]:w-4">
                      <Building2 size={16} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                        {org.name}
                        <span
                          className={
                            org.status === 'active' ? CHIP_GREEN : org.status === 'suspended' ? CHIP_AMBER : CHIP_RED
                          }
                        >
                          {org.status}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                        {org.memberCount} member{org.memberCount === 1 ? '' : 's'}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
            <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
              <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
                Stats
              </div>
            </div>
            <div className="flex flex-col gap-2 p-4">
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
          <div className="mb-5 flex gap-0.5 border-b border-[var(--border-c)]">
            <SubTab active={tab === 'members'} onClick={() => setTab('members')}>
              Members{' '}
              <span className="rounded-lg bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
                {selectedOrg ? members.length : users.length}
              </span>
            </SubTab>
            {selectedOrg && (
              <SubTab active={tab === 'workers'} onClick={() => setTab('workers')}>
                Workers
              </SubTab>
            )}
            {selectedOrg && (
              <SubTab active={tab === 'settings'} onClick={() => setTab('settings')}>
                Settings
              </SubTab>
            )}
          </div>
          {isLoading ? (
            <LoadingState />
          ) : loadError && users.length === 0 && organizations.length === 0 ? (
            <ErrorState title="Failed to load data" message={loadError} onRetry={reloadAll} />
          ) : (
            <>
              {!selectedOrg && (
                <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors mb-3.5">
                  <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
                    <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
                      All Users
                    </div>
                    <div className="flex gap-1">
                      {(editingUser || inviting) && (
                        <button
                          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                          onClick={() => {
                            setEditingUser(null);
                            setInviting(false);
                          }}
                        >
                          <X size={12} />
                          Close
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="mb-2.5 flex items-center gap-2">
                      <input
                        className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                        placeholder="Search by name or email..."
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                      />
                      <select
                        className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                        value={roleFilter}
                        onChange={(e) => setRoleFilter(e.target.value)}
                      >
                        <option value="all">All roles</option>
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                      <select
                        className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                      >
                        <option value="all">All statuses</option>
                        {STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>

                    {filtered.length === 0 ? (
                      <EmptyState title="No users found" subtitle="Adjust the search or invite a new user." />
                    ) : (
                      <div className="flex flex-col">
                        {filtered.map((user) => (
                          <div
                            key={user.id}
                            className="flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors last:border-b-0 hover:bg-[var(--bg-2)]"
                          >
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)] [&>svg]:h-4 [&>svg]:w-4">
                              {user.name.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                                {user.name}
                                <span className={roleChip(user.role)}>{user.role}</span>
                                <span className={statusChip(user.status)}>{user.status}</span>
                                {user.provider && <span className={CHIP_BLUE}>{user.provider}</span>}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                                {user.email}
                                {user.lastActive ? ` · last active ${user.lastActive}` : ''}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
                                onClick={() => openEdit(user)}
                              >
                                Edit
                              </button>
                              <button
                                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] text-[var(--red)]"
                                onClick={() => removeUser(user)}
                              >
                                Remove
                              </button>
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
                  onCancel={() => {
                    setEditingUser(null);
                  }}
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
            <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors mb-3.5">
              <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
                <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
                  Create Organization
                </div>
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                  onClick={() => setCreatingOrg(false)}
                >
                  <X size={12} />
                </button>
              </div>
              <div className="flex gap-2 p-4">
                <input
                  className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="Organization name"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') createOrganization();
                  }}
                />
                <button
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                  onClick={createOrganization}
                >
                  <Building2 size={14} />
                  Create
                </button>
              </div>
            </div>
          )}

          {selectedOrg && tab === 'members' && (
            <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
              <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
                <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
                  {selectedOrg.name} Members
                </div>
                <span className={CHIP_BLUE}>{members.length}</span>
              </div>
              <div className="p-4">
                <div className="mb-3 flex gap-2">
                  <input
                    className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                    placeholder="Email of an existing user (or invite them)"
                    value={newMemberEmail}
                    onChange={(e) => setNewMemberEmail(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') addMember();
                    }}
                  />
                  <select
                    className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors w-[140px]"
                    value={newMemberRole}
                    onChange={(e) => setNewMemberRole(e.target.value as OrganizationMemberRole)}
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <button
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                    onClick={addMember}
                    disabled={!newMemberEmail.trim()}
                  >
                    <UserPlus size={14} />
                    Add
                  </button>
                </div>

                {members.length === 0 ? (
                  <EmptyState title="No members yet" subtitle="Add the first member to this organization." />
                ) : (
                  <div className="flex flex-col">
                    {members.map((member) => {
                      const user = users.find((u) => u.id === member.userId);
                      const displayName = user?.name ?? member.userId;
                      const displayEmail = user?.email ?? '';
                      return (
                        <div
                          key={member.id}
                          className="flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors last:border-b-0 hover:bg-[var(--bg-2)]"
                        >
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)] [&>svg]:h-4 [&>svg]:w-4">
                            {displayName.slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                              {displayName}
                              {!user && <span className={CHIP_RED}>pending</span>}
                              <span className={roleChip(member.role)}>{member.role}</span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                              {displayEmail}
                              {member.joinedAt ? ` · joined ${new Date(member.joinedAt).toLocaleDateString()}` : ''}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <select
                              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors h-7 w-[110px] px-1.5 py-0.5 text-xs"
                              value={member.role}
                              onChange={(e) => updateMemberRole(member, e.target.value as OrganizationMemberRole)}
                            >
                              {ROLES.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </select>
                            <button
                              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] text-[var(--red)]"
                              onClick={() => removeMember(member)}
                            >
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
            <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
              <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
                <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
                  Workers
                </div>
              </div>
              <div className="p-4">
                <EmptyState
                  title="No workers configured"
                  subtitle="Worker assignments, active workflows, and skill usage will surface here once invoked."
                />
              </div>
            </div>
          )}

          {selectedOrg && tab === 'settings' && (
            <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
              <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
                <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
                  Organization Settings
                </div>
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] text-[var(--red)]"
                  onClick={deleteOrg}
                >
                  <Trash2 size={12} />
                  Delete
                </button>
              </div>
              <div className="flex flex-col gap-3 p-4">
                <Field label="Name">
                  <input
                    className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                    value={orgSettings?.name ?? ''}
                    onChange={(e) => setOrgSettings((s) => (s ? { ...s, name: e.target.value } : s))}
                  />
                </Field>
                <Field label="Slug">
                  <input
                    className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                    value={orgSettings?.slug ?? ''}
                    onChange={(e) => setOrgSettings((s) => (s ? { ...s, slug: e.target.value } : s))}
                  />
                </Field>
                <div className="flex justify-end">
                  <button
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                    onClick={saveOrgSettings}
                  >
                    <Save size={14} />
                    Save changes
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
function StatRow({
  label,
  value,
  tone,
  action,
}: {
  label: string;
  value: number | string;
  tone?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 rounded-md border border-[var(--border-c)] px-3 py-2 transition-colors hover:bg-[var(--bg-2)]">
      <div className="min-w-0 flex-1">
        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">{label}</div>
        <div className="text-base font-semibold">{value}</div>
      </div>
      {tone && (
        <span
          className={
            tone === 'green' ? CHIP_GREEN : tone === 'purple' ? CHIP_PURPLE : tone === 'red' ? CHIP_RED : CHIP_BLUE
          }
        />
      )}
      {action}
    </div>
  );
}

function UserFormCard({
  editing,
  editName,
  editEmail,
  editRole,
  onName,
  onEmail,
  onRole,
  onSave,
  onCancel,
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
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors mb-3.5">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
          Edit User
        </div>
        <button
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={onCancel}
        >
          <X size={12} />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3 p-4">
        <Field label="Name">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={editName}
            onChange={(e) => onName(e.target.value)}
          />
        </Field>
        <Field label="Email">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={editEmail}
            onChange={(e) => onEmail(e.target.value)}
          />
        </Field>
        <Field label="Role">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={editRole}
            onChange={(e) => onRole(e.target.value as User['role'])}
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex items-end gap-2">
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={onSave}
          >
            <Save size={14} />
            Save changes
          </button>
        </div>
      </div>
      {editing?.id && (
        <div className="px-4 pb-4">
          <span className={CHIP_BLUE}>editing {editing.email}</span>
        </div>
      )}
    </div>
  );
}

function InviteCard({
  email,
  role,
  onEmail,
  onRole,
  onInvite,
  onCancel,
}: {
  email: string;
  role: User['role'];
  onEmail: (v: string) => void;
  onRole: (v: User['role']) => void;
  onInvite: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors mb-3.5">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
          Invite User
        </div>
        <button
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={onCancel}
        >
          <X size={12} />
        </button>
      </div>
      <div className="grid grid-cols-[1fr_160px_auto] items-end gap-3 p-4">
        <Field label="Email">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={email}
            onChange={(e) => onEmail(e.target.value)}
            placeholder="teammate@example.com"
            onKeyDown={(e) => {
              if (e.key === 'Enter') onInvite();
            }}
          />
        </Field>
        <Field label="Role">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={role}
            onChange={(e) => onRole(e.target.value as User['role'])}
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </Field>
        <button
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
          onClick={onInvite}
          disabled={!email.trim()}
        >
          <UserPlus size={14} />
          Send invite
        </button>
      </div>
    </div>
  );
}
