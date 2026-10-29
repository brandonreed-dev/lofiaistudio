import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ApiTokenScope,
  CreatedApiToken,
  Organization,
  OrganizationMember,
  RoleDefinition,
  UserApiTokensResponse,
  UserSessionsResponse,
} from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { collectionKeys } from './collections';

/**
 * Users, organizations and the security policy — the Users panel's reads.
 *
 * Server state, so it lives in the query cache rather than in a store: the panel's
 * figures and its table are derived from these rows, and a write invalidates the
 * collection it changed instead of reloading everything by hand (which is what the
 * panel did, with a `Promise.all` and an `isLoading` flag it toggled itself).
 *
 * `useUsers` stays in `collections.ts` — it is the generic collection read and the
 * Tasks board uses it too, so a second hook would be a second name for the same
 * cache entry.
 */

export const userKeys = {
  /** One user's live sessions; the key is per user, so two panels cannot collide. */
  sessions: (userId: string) => ['userSessions', userId] as const,
  /** Every live session, for the panel's studio-wide figure. */
  allSessions: ['userSessions', 'all'] as const,
  /** One user's personal API tokens (never the hashes, never the raw values). */
  tokens: (userId: string) => ['apiTokens', userId] as const,
  /** Every organization membership, for the per-user organization chips. */
  organizationMembers: ['organizationMembers'] as const,
  roles: ['roles'] as const,
};

/** Organizations (`GET /api/organizations`). */
export function useOrganizations() {
  return useQuery({
    queryKey: collectionKeys.name('organizations'),
    queryFn: () => api<Organization[]>('/api/organizations'),
  });
}

/**
 * Every membership in one read.
 *
 * `GET /api/organizations/:orgId/members` answers one organization at a time, so
 * drawing a column of organization chips would cost a request per organization.
 */
export function useOrganizationMembers() {
  return useQuery({
    queryKey: userKeys.organizationMembers,
    queryFn: () => api<OrganizationMember[]>('/api/organizationMembers'),
  });
}

/** The stored role matrix (`GET /api/roles`), seeded with the four built-ins. */
export function useRoles() {
  return useQuery({
    queryKey: userKeys.roles,
    queryFn: () => api<RoleDefinition[]>('/api/roles'),
  });
}

/** One user's live sessions, and which of them is the caller's own. */
export function useUserSessions(userId: string | null | undefined) {
  return useQuery({
    queryKey: userKeys.sessions(userId ?? ''),
    queryFn: () => api<UserSessionsResponse>(`/api/users/${userId}/sessions`),
    enabled: Boolean(userId),
  });
}

/**
 * Every live session in the studio (`GET /api/userSessions`).
 *
 * The per-user route answers one account at a time, so the panel's "Active sessions"
 * figure would otherwise cost a request per account. `null` in the returned `count`
 * means the read has not answered — the panel shows `—`, never `0`.
 */
export function useAllSessions() {
  return useQuery({
    queryKey: userKeys.allSessions,
    queryFn: () => api<UserSessionsResponse>('/api/userSessions'),
  });
}

/** End one session, then refresh that user's list and the studio-wide figure. */
export function useRevokeSession(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) =>
      api<boolean>(`/api/users/${userId}/sessions/${sessionId}/revoke`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: userKeys.sessions(userId) });
      void queryClient.invalidateQueries({ queryKey: userKeys.allSessions });
    },
  });
}

/** Sign a user out everywhere, then refresh both session reads. */
export function useRevokeAllSessions(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<{ revoked: number }>(`/api/users/${userId}/sessions/revoke-all`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: userKeys.sessions(userId) });
      void queryClient.invalidateQueries({ queryKey: userKeys.allSessions });
    },
  });
}

/** One user's personal API tokens. */
export function useUserTokens(userId: string | null | undefined) {
  return useQuery({
    queryKey: userKeys.tokens(userId ?? ''),
    queryFn: () => api<UserApiTokensResponse>(`/api/users/${userId}/tokens`),
    enabled: Boolean(userId),
  });
}

/**
 * Mint a token.
 *
 * The response is the only time the raw value exists outside the server, so the caller keeps it in
 * component state until the user says they copied it — refetching the list afterwards is what
 * proves the list itself cannot show it again.
 */
export function useCreateApiToken(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; scopes: ApiTokenScope[] }) =>
      api<CreatedApiToken>(`/api/users/${userId}/tokens`, { method: 'POST', body: JSON.stringify(input) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: userKeys.tokens(userId) });
    },
  });
}

/** Revoke a token; the list is refetched so the row disappears. */
export function useRevokeApiToken(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (tokenId: string) =>
      api<boolean>(`/api/users/${userId}/tokens/${tokenId}/revoke`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: userKeys.tokens(userId) });
    },
  });
}
