import { useMemo } from 'react';
import type { Organization, OrganizationMember, RoleDefinition, User } from '@lofiaistudio/shared';
import { useUsers } from '@/lib/queries/collections';
import { useActivity } from '@/lib/queries/orchestration';
import { useAllSessions, useOrganizationMembers, useOrganizations, useRoles } from '@/lib/queries/users';
import { useAuthStore } from '@/stores/authStore';
import { AUDIT_FAMILIES } from '../usersCatalog';
import { accessChecks, buildOrganizationRows, buildUserRows, usersKpis } from '../usersHelpers';

/** Every event type the audit log can show — the families' union, de-duplicated. */
export const AUDIT_TYPES: string[] = [
  ...new Set(AUDIT_FAMILIES.flatMap((family) => family.types as readonly string[])),
];

/** Stable empties, so a read that has not answered does not churn every memo below. */
const NO_USERS: User[] = [];
const NO_ORGANIZATIONS: Organization[] = [];
const NO_MEMBERS: OrganizationMember[] = [];
const NO_ROLES: RoleDefinition[] = [];

/**
 * The panel's one read surface.
 *
 * Five reads, each the query its own surface already uses (users and organizations
 * are the generic collection reads, roles are the matrix's, sessions are per-user and
 * studio-wide, activity is the log's) — so opening the console costs no new endpoint
 * and React Query dedupes whatever is cached.
 *
 * Everything the tabs render is derived here, once, so the table, the figures, the
 * health card and the organizations grid cannot disagree about the same account.
 */
export function useUsersData() {
  const signedInUserId = useAuthStore((state) => state.user?.id ?? null);
  const usersQuery = useUsers();
  const organizationsQuery = useOrganizations();
  const membersQuery = useOrganizationMembers();
  const rolesQuery = useRoles();
  const sessionsQuery = useAllSessions();
  // One request for the log, filtered to the event types this console shows.
  const activityQuery = useActivity({ type: AUDIT_TYPES.join(','), limit: '1000' });

  const users = usersQuery.data ?? NO_USERS;
  const organizations = organizationsQuery.data ?? NO_ORGANIZATIONS;
  const members = membersQuery.data ?? NO_MEMBERS;
  const roles = rolesQuery.data ?? NO_ROLES;
  const activity = activityQuery.data ?? [];

  const rows = useMemo(
    () => buildUserRows(users, members, organizations, signedInUserId),
    [users, members, organizations, signedInUserId],
  );
  const organizationRows = useMemo(
    () => buildOrganizationRows(organizations, members, users),
    [organizations, members, users],
  );
  const checks = useMemo(() => accessChecks(users, roles), [users, roles]);
  const kpis = useMemo(
    () => usersKpis(users, organizations, sessionsQuery.data ? sessionsQuery.data.sessions.length : null),
    [users, organizations, sessionsQuery.data],
  );

  return {
    users,
    organizations,
    members,
    roles,
    activity,
    rows,
    organizationRows,
    checks,
    kpis,
    signedInUserId,
    isLoading: usersQuery.isLoading || organizationsQuery.isLoading,
    /** A failed users/organizations read blanks the tab; the others degrade. */
    error: usersQuery.isError ? 'The account list could not be loaded.' : null,
    refetch: () => {
      void usersQuery.refetch();
      void organizationsQuery.refetch();
      void membersQuery.refetch();
      void rolesQuery.refetch();
      void activityQuery.refetch();
    },
  };
}
