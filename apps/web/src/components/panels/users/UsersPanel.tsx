import { useCallback, useRef, useState } from 'react';
import type { ApiTokenSummary } from '@lofiaistudio/shared';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { useAppDialog } from '@/components/ui/dialog';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useAuthStore } from '@/stores/authStore';
import { useUsersStore } from '@/stores/usersStore';
import { pathForView } from '@/routes/routePaths';
import { downloadBlob } from '@/lib/services/downloadFile';
import { serializeActivityCsv } from '@/lib/services/activityExport';
import {
  useCreateApiToken,
  useRevokeAllSessions,
  useRevokeApiToken,
  useRevokeSession,
  useUserSessions,
  useUserTokens,
} from '@/lib/queries/users';
import { useSecurityPolicy, useUpdateSecurityPolicy } from '@/lib/queries/security';
import { auditFamilyCounts, auditRows, filterAudit } from './auditHelpers';
import { organizationDraftFrom, userDraftDirty, userDraftFrom } from './usersEditorHelpers';
import { parseUsersTab, usersTabSearch, type UsersTab } from './usersPanelHelpers';
import { toggleCapability } from './rolesHelpers';
import { useUsersData } from './hooks/useUsersData';
import { useUserActions } from './hooks/useUserActions';
import { useUsersHotkeys } from './hooks/useUsersHotkeys';
import { UsersHeader } from './parts/UsersHeader';
import { UsersKpiRow } from './parts/UsersKpiRow';
import { UsersTabs } from './parts/UsersTabs';
import { MembersTab } from './parts/members/MembersTab';
import { InviteDialog } from './parts/members/InviteDialog';
import { RolesMatrix } from './parts/roles/RolesMatrix';
import { OrganizationsTab } from './parts/organizations/OrganizationsTab';
import { OrganizationDialog } from './parts/organizations/OrganizationDialog';
import { SecurityTab } from './parts/security/SecurityTab';
import { AuditTab } from './parts/audit/AuditTab';
import { UserLightbox } from './parts/lightbox/UserLightbox';
import type {
  Organization,
  OrganizationDraft,
  RoleDefinition,
  SecurityPolicy,
  User,
  UserDraft,
  UserRow,
} from './types';

/**
 * The Users console.
 *
 * Five tabs over one dataset: the accounts, their organizations, the stored role
 * matrix, the security policy and the audit log. Everything each tab renders is
 * derived from the reads in `useUsersData`, so the figures, the table, the health
 * card and the audit rows cannot disagree — and every write goes through
 * `useUserActions`, so the guards and the toasts live in one place.
 *
 * The tab is **URL state** (`?tab=`), which is what lets `/roles` redirect here. The
 * filters and the selection live in `usersStore`; each dialog's draft lives here,
 * because each belongs to one surface.
 */
export function UsersPanel() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const tab = parseUsersTab(searchParams.get('tab'));
  const setTab = useCallback(
    (next: UsersTab) => navigate(`${pathForView('users')}${usersTabSearch(next)}`, { replace: true }),
    [navigate],
  );

  const data = useUsersData();
  const actions = useUserActions();
  const dialog = useAppDialog();
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const authStatus = useAuthStore((state) => state.status);
  const auditFilters = useUsersStore((state) => state.audit);
  const setAuditFamily = useUsersStore((state) => state.setAuditFamily);
  const setAuditSearch = useUsersStore((state) => state.setAuditSearch);
  const searchRef = useRef<HTMLInputElement>(null);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [orgDialog, setOrgDialog] = useState<{
    open: boolean;
    organization: Organization | null;
    draft: OrganizationDraft | null;
  }>({ open: false, organization: null, draft: null });
  const [securityDraft, setSecurityDraft] = useState<SecurityPolicy | null>(null);
  /** Stable empty, so a token list that has not loaded does not churn the lightbox. */
  const NO_TOKENS: ApiTokenSummary[] = [];

  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [userDraft, setUserDraft] = useState<UserDraft | null>(null);

  const audit = auditRows(data.activity);
  const auditCounts = auditFamilyCounts(audit);
  const auditVisible = filterAudit(audit, auditFilters);

  const selectedRow = data.rows.find((row) => row.user.id === selectedUserId) ?? null;
  const sessionsQuery = useUserSessions(selectedUserId);
  const revokeSession = useRevokeSession(selectedUserId ?? '');
  const revokeAll = useRevokeAllSessions(selectedUserId ?? '');
  const tokensQuery = useUserTokens(selectedUserId);
  const createToken = useCreateApiToken(selectedUserId ?? '');
  const revokeToken = useRevokeApiToken(selectedUserId ?? '');
  const policyQuery = useSecurityPolicy();
  const updatePolicy = useUpdateSecurityPolicy();
  const policy = policyQuery.data;
  const effectivePolicy = securityDraft ?? policy ?? null;

  const openUser = useCallback(
    (row: UserRow) => {
      setSelectedUserId(row.user.id);
      setUserDraft(userDraftFrom(row.user, data.members));
    },
    [data.members],
  );

  const closeUser = useCallback(() => {
    setSelectedUserId(null);
    setUserDraft(null);
  }, []);

  useUsersHotkeys({
    searchRef,
    onNewInvite: () => setInviteOpen(true),
    onEscape: () => {
      if (selectedUserId) closeUser();
      else if (inviteOpen) setInviteOpen(false);
      else if (orgDialog.open) setOrgDialog({ open: false, organization: null, draft: null });
    },
  });

  /** Confirm, then remove one account. */
  const confirmRemoveUser = async (user: User) => {
    const ok = await dialog.confirm({
      title: `Remove ${user.name}?`,
      message: 'Their sessions end immediately. Their work stays in the studio.',
      confirmLabel: 'Remove user',
      danger: true,
    });
    if (ok) await actions.removeUser(user);
  };

  /** Confirm once, then remove every account the bulk plan allowed. */
  const confirmBulkRemove = async (rows: readonly UserRow[]) => {
    const ok = await dialog.confirm({
      title: `Remove ${rows.length} account${rows.length === 1 ? '' : 's'}?`,
      message: 'Their sessions end immediately. Their work stays in the studio.',
      confirmLabel: 'Remove',
      danger: true,
    });
    if (ok) await actions.bulk(rows, (user) => actions.removeUser(user), 'Removed');
  };

  /** Confirm, then delete an organization (its memberships go with it). */
  const confirmRemoveOrganization = async (organization: Organization) => {
    const ok = await dialog.confirm({
      title: `Delete “${organization.name}”?`,
      message: 'Accounts stay in the studio; they lose this organization’s label.',
      confirmLabel: 'Delete organization',
      danger: true,
    });
    if (ok) await actions.removeOrganization(organization);
  };

  /** Grant or revoke one capability for one role, writing the whole map. */
  const toggleRoleCapability = (role: RoleDefinition, capability: string) => {
    const granted = !role.permissions[capability];
    const permissions = toggleCapability(role.permissions, capability);
    void actions.setRolePermissions(
      role.id,
      permissions,
      `${granted ? 'Granted' : 'Revoked'} “${capability}” for ${role.name}`,
    );
  };

  /** Export exactly the audit rows on screen. */
  const exportAudit = () => {
    downloadBlob(
      serializeActivityCsv(auditVisible.map((row) => row.event)),
      'text/csv',
      `users-audit-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`,
    );
  };

  if (data.error) {
    return (
      <div className="mx-auto max-w-[1400px] px-7 pb-12 pt-6">
        <ErrorState title="The console could not be loaded" message={data.error} onRetry={data.refetch} />
      </div>
    );
  }

  const roleCounts: Record<string, number> = {};
  for (const user of data.users) roleCounts[user.role] = (roleCounts[user.role] ?? 0) + 1;

  return (
    <div className="mx-auto max-w-[1400px] px-7 pb-12 pt-6">
      {dialog.dialog}
      <UsersHeader
        onNewOrganization={() =>
          setOrgDialog({ open: true, organization: null, draft: { name: '', slug: '', status: 'active' } })
        }
        onInvite={() => setInviteOpen(true)}
      />

      {data.isLoading ? (
        <LoadingState />
      ) : (
        <>
          <UsersKpiRow kpis={data.kpis} checks={data.checks} />
          <UsersTabs
            tab={tab}
            onSelect={setTab}
            counts={{
              members: data.users.length,
              roles: data.roles.length,
              organizations: data.organizations.length,
              audit: audit.length,
            }}
          />

          {tab === 'members' && (
            <MembersTab
              rows={data.rows}
              organizations={data.organizations}
              actions={actions}
              searchRef={searchRef}
              onOpen={openUser}
              onRemove={(row) => void confirmRemoveUser(row.user)}
              onBulkRemove={(rows) => void confirmBulkRemove(rows)}
            />
          )}

          {tab === 'roles' && (
            <RolesMatrix
              roles={data.roles}
              counts={roleCounts}
              busy={actions.busy}
              onToggle={toggleRoleCapability}
              onReset={() => void actions.resetRolePermissions()}
            />
          )}

          {tab === 'organizations' && (
            <OrganizationsTab
              rows={data.organizationRows}
              busy={actions.busy}
              onNew={() =>
                setOrgDialog({ open: true, organization: null, draft: { name: '', slug: '', status: 'active' } })
              }
              onEdit={(organization) =>
                setOrgDialog({ open: true, organization, draft: organizationDraftFrom(organization) })
              }
              onDelete={(organization) => void confirmRemoveOrganization(organization)}
              onOpenMember={(userId) => {
                const row = data.rows.find((candidate) => candidate.user.id === userId);
                if (row) openUser(row);
              }}
            />
          )}

          {tab === 'security' &&
            (effectivePolicy ? (
              <SecurityTab
                policy={policy ?? effectivePolicy}
                draft={effectivePolicy}
                authStatus={authStatus}
                busy={actions.busy || updatePolicy.isPending}
                onChange={(patch) => setSecurityDraft({ ...effectivePolicy, ...patch })}
                onSave={() => {
                  void updatePolicy
                    .mutateAsync(effectivePolicy)
                    .then(() => {
                      setSecurityDraft(null);
                      pushToast('Security settings saved');
                    })
                    .catch((error: unknown) =>
                      pushToast(error instanceof Error ? error.message : 'Failed to save the security settings'),
                    );
                }}
                onDiscard={() => setSecurityDraft(null)}
              />
            ) : (
              <LoadingState />
            ))}

          {tab === 'audit' && (
            <AuditTab
              rows={auditVisible}
              counts={auditCounts}
              filters={auditFilters}
              onFilterChange={(patch) => {
                if (patch.family !== undefined) setAuditFamily(patch.family);
                if (patch.search !== undefined) setAuditSearch(patch.search);
              }}
              onExport={exportAudit}
            />
          )}
        </>
      )}

      <InviteDialog
        open={inviteOpen}
        users={data.users}
        organizations={data.organizations}
        busy={actions.busy}
        error={null}
        onClose={() => setInviteOpen(false)}
        onSubmit={(input) => {
          void actions.invite(input).then((ok) => {
            if (ok) setInviteOpen(false);
          });
        }}
      />

      <OrganizationDialog
        open={orgDialog.open}
        draft={orgDialog.draft}
        isNew={!orgDialog.organization}
        busy={actions.busy}
        onChange={(patch) =>
          setOrgDialog((current) => ({ ...current, draft: current.draft ? { ...current.draft, ...patch } : null }))
        }
        onClose={() => setOrgDialog({ open: false, organization: null, draft: null })}
        onSubmit={() => {
          if (!orgDialog.draft) return;
          void actions.saveOrganization(orgDialog.organization, orgDialog.draft).then((ok) => {
            if (ok) setOrgDialog({ open: false, organization: null, draft: null });
          });
        }}
      />

      <UserLightbox
        open={Boolean(selectedRow)}
        row={selectedRow}
        draft={userDraft}
        roles={data.roles}
        organizations={data.organizations}
        memberships={data.members}
        sessions={sessionsQuery.data?.sessions ?? []}
        sessionsLoading={sessionsQuery.isLoading}
        {...(sessionsQuery.data?.currentSessionId ? { currentSessionId: sessionsQuery.data.currentSessionId } : {})}
        activity={data.activity.filter((event) => event.userId === selectedUserId)}
        busy={actions.busy || revokeSession.isPending || revokeAll.isPending}
        canEdit={Boolean(userDraft && selectedRow && userDraftDirty(userDraft, selectedRow.user, data.members))}
        onChange={(patch) => setUserDraft((current) => (current ? { ...current, ...patch } : current))}
        onSave={() => {
          if (selectedRow && userDraft) void actions.saveDraft(selectedRow.user, userDraft, data.members);
        }}
        onClose={closeUser}
        onToggleStatus={() => {
          if (selectedRow) {
            void actions.setStatus(selectedRow.user, selectedRow.user.status === 'disabled' ? 'active' : 'disabled');
          }
        }}
        onRemove={() => {
          if (selectedRow) void confirmRemoveUser(selectedRow.user);
        }}
        onRevokeSession={(sessionId) => void revokeSession.mutate(sessionId)}
        onRevokeAll={() => void revokeAll.mutate()}
        tokens={tokensQuery.data?.tokens ?? NO_TOKENS}
        tokensLoading={tokensQuery.isLoading}
        onCreateToken={async (input) => (await createToken.mutateAsync(input)).token}
        onRevokeToken={(tokenId) => void revokeToken.mutate(tokenId)}
      />
    </div>
  );
}
