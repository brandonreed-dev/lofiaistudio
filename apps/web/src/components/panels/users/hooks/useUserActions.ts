import { useCallback, useState } from 'react';
import type { Organization, OrganizationMember, Role, User } from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { userKeys } from '@/lib/queries/users';
import { membershipPlan, organizationPatchFromDraft, userPatchFromDraft } from '../usersEditorHelpers';
import type { OrganizationDraft, UserDraft, UserRow } from '../types';

/**
 * The panel's one write surface.
 *
 * Called once at the root and handed down, so the table, the bulk bar, the invite
 * dialog, the organization dialog and the lightbox share one path for every write —
 * including the two things that are easy to get wrong: a membership change is a set
 * of adds and removes (memberships are their own collection), and a save invalidates
 * the reads it changed rather than reloading everything.
 */
export function useUserActions() {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['collection', 'users'] }),
      queryClient.invalidateQueries({ queryKey: ['collection', 'organizations'] }),
      queryClient.invalidateQueries({ queryKey: userKeys.organizationMembers }),
      queryClient.invalidateQueries({ queryKey: userKeys.roles }),
      queryClient.invalidateQueries({ queryKey: userKeys.allSessions }),
      queryClient.invalidateQueries({ queryKey: ['activity'] }),
    ]);
  }, []);

  /** Run a write, then refresh; report the failure rather than swallowing it. */
  const run = useCallback(
    async (work: () => Promise<unknown>, failure: string) => {
      setBusy(true);
      try {
        await work();
        await refresh();
        return true;
      } catch (error) {
        pushToast(error instanceof Error ? error.message : failure);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [pushToast, refresh],
  );

  const invite = useCallback(
    async (input: { emails: string[]; role: Role; organizationIds: string[] }) =>
      run(async () => {
        for (const email of input.emails) {
          const created = await api<User>('/api/users', {
            method: 'POST',
            body: JSON.stringify({
              email,
              name: email.split('@')[0],
              role: input.role,
              status: 'invited',
              provider: 'local',
            }),
          });
          for (const orgId of input.organizationIds) {
            await api(`/api/organizations/${orgId}/members`, {
              method: 'POST',
              body: JSON.stringify({ userId: created.id, role: input.role, invitedBy: 'local-user' }),
            });
          }
        }
        pushToast(
          `${input.emails.length} invitation${input.emails.length === 1 ? '' : 's'} created — nothing was emailed.`,
        );
      }, 'Failed to invite'),
    [run, pushToast],
  );

  const updateUser = useCallback(
    async (user: User, patch: Partial<User>) =>
      run(async () => {
        await api(`/api/users/${user.id}`, { method: 'PUT', body: JSON.stringify(patch) });
        pushToast('Saved changes');
      }, 'Failed to save'),
    [run, pushToast],
  );

  const saveDraft = useCallback(
    async (user: User, draft: UserDraft, members: readonly OrganizationMember[]) => {
      const patch = userPatchFromDraft(draft, user);
      const plan = membershipPlan(user.id, draft.organizationIds, members);
      return run(async () => {
        if (Object.keys(patch).length > 0) {
          await api(`/api/users/${user.id}`, { method: 'PUT', body: JSON.stringify(patch) });
        }
        for (const orgId of plan.add) {
          await api(`/api/organizations/${orgId}/members`, {
            method: 'POST',
            body: JSON.stringify({ userId: user.id, role: draft.role, invitedBy: 'local-user' }),
          });
        }
        for (const memberId of plan.removeMemberIds) {
          await api(`/api/organizations/${user.id}/members/${memberId}`, { method: 'DELETE' });
        }
        pushToast('Saved changes');
      }, 'Failed to save');
    },
    [run, pushToast],
  );

  const setStatus = useCallback(
    async (user: User, status: User['status']) =>
      run(async () => {
        await api(`/api/users/${user.id}`, { method: 'PUT', body: JSON.stringify({ status }) });
        pushToast(status === 'disabled' ? `${user.name} disabled` : `${user.name} enabled`);
      }, 'Failed to change the status'),
    [run, pushToast],
  );

  const setRole = useCallback(
    async (user: User, role: Role) =>
      run(async () => {
        await api(`/api/users/${user.id}`, { method: 'PUT', body: JSON.stringify({ role }) });
        pushToast(`${user.name} is now ${role}`);
      }, 'Failed to change the role'),
    [run, pushToast],
  );

  const removeUser = useCallback(
    async (user: User) =>
      run(async () => {
        await api(`/api/users/${user.id}`, { method: 'DELETE' });
        pushToast(`${user.name} removed`);
      }, 'Failed to remove'),
    [run, pushToast],
  );

  /** A bulk action over the rows the plan allowed. */
  const bulk = useCallback(
    async (rows: readonly UserRow[], work: (user: User) => Promise<unknown>, label: string) =>
      run(async () => {
        for (const row of rows) await work(row.user);
        pushToast(`${label} ${rows.length} account${rows.length === 1 ? '' : 's'}`);
      }, `Failed to ${label.toLowerCase()}`),
    [run, pushToast],
  );

  /** Add accounts to an organization (a membership row each, not a field write). */
  const addToOrganization = useCallback(
    async (rows: readonly UserRow[], organizationId: string) =>
      run(async () => {
        for (const row of rows) {
          await api(`/api/organizations/${organizationId}/members`, {
            method: 'POST',
            body: JSON.stringify({ userId: row.user.id, role: row.user.role, invitedBy: 'local-user' }),
          });
        }
        pushToast(`Added ${rows.length} account${rows.length === 1 ? '' : 's'} to the organization`);
      }, 'Failed to add to the organization'),
    [run, pushToast],
  );

  /**
   * Write one role's whole permission map.
   *
   * The server's validator checks **every** capability, so a delta would be judged
   * against the stored row anyway — the matrix sends the map it just computed.
   */
  const setRolePermissions = useCallback(
    async (roleId: string, permissions: Record<string, boolean>, label: string) =>
      run(async () => {
        await api(`/api/roles/${roleId}`, { method: 'PUT', body: JSON.stringify({ permissions }) });
        pushToast(label);
      }, 'Failed to save the permission'),
    [run, pushToast],
  );

  /** Restore the built-in permission defaults for every known role. */
  const resetRolePermissions = useCallback(
    async () =>
      run(async () => {
        await api('/api/roles/reset', { method: 'POST' });
        pushToast('Role permissions reset to the recommended defaults');
      }, 'Failed to reset the permissions'),
    [run, pushToast],
  );

  const saveOrganization = useCallback(
    async (organization: Organization | null, draft: OrganizationDraft) =>
      run(async () => {
        if (organization) {
          const patch = organizationPatchFromDraft(draft, organization);
          await api(`/api/organizations/${organization.id}`, { method: 'PUT', body: JSON.stringify(patch) });
          pushToast('Organization updated');
          return;
        }
        await api('/api/organizations', {
          method: 'POST',
          body: JSON.stringify({
            name: draft.name.trim(),
            slug: draft.slug.trim(),
            status: draft.status,
            createdBy: 'local-user',
            memberCount: 0,
          }),
        });
        pushToast('Organization created');
      }, 'Failed to save the organization'),
    [run, pushToast],
  );

  const removeOrganization = useCallback(
    async (organization: Organization) =>
      run(async () => {
        await api(`/api/organizations/${organization.id}`, { method: 'DELETE' });
        pushToast('Organization deleted');
      }, 'Failed to delete the organization'),
    [run, pushToast],
  );

  return {
    busy,
    invite,
    updateUser,
    saveDraft,
    setStatus,
    setRole,
    removeUser,
    bulk,
    addToOrganization,
    setRolePermissions,
    resetRolePermissions,
    saveOrganization,
    removeOrganization,
  };
}
