import { useQuery } from '@tanstack/react-query';
import type {
  SocialAccount,
  SocialAccountTestResult,
  SocialAnalytics,
  SocialInboundItem,
  SocialPlatformDef,
  SocialPost,
  SocialSummary,
  SocialSyncResult,
} from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import { projectIdForCreate } from '@/stores/projectScopeStore';

/**
 * The Socials panel's server state.
 *
 * **`summary` is one read, shared.** The sidebar badge and the panel's KPI row both
 * use `useSocialSummary`, so a figure cannot disagree with the number in the nav —
 * the `InboxSummary` arrangement, for the same reason.
 *
 * Accounts are masked by the server: `SocialAccount.accessToken` (and the other
 * secrets) arrive as `•••` stubs, and sending one back on save is a no-op because
 * the route recognises it. Nothing here ever sees a real credential.
 */

export const socialKeys = {
  accounts: ['social-accounts'] as const,
  /** The badge + KPI row's shared read. */
  summary: ['social-summary'] as const,
  platforms: ['social-platforms'] as const,
  posts: ['social-posts'] as const,
  inbound: ['social-inbox'] as const,
  analytics: ['social-analytics'] as const,
};

/** Every connected account, masked. */
export function useSocialAccounts() {
  return useQuery({
    queryKey: socialKeys.accounts,
    queryFn: () => api<SocialAccount[]>('/api/social/accounts'),
  });
}

/** The one summary read: counts, audience, queue depth. */
export function useSocialSummary() {
  return useQuery({
    queryKey: socialKeys.summary,
    queryFn: () => api<SocialSummary>('/api/social/summary'),
  });
}

/**
 * The platform catalogue, with each one's credential fields and blocker.
 *
 * Read from the server rather than duplicated in the bundle: the table that decides
 * whether a Connect button is offered is the table the server enforces.
 */
export function useSocialPlatforms() {
  return useQuery({
    queryKey: socialKeys.platforms,
    queryFn: () => api<SocialPlatformDef[]>('/api/social/platforms'),
  });
}

/** Refresh what a write can change. */
async function refreshAccounts(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: socialKeys.accounts });
  await queryClient.invalidateQueries({ queryKey: socialKeys.summary });
}

/**
 * Prove a draft's credentials without storing them.
 *
 * Answers `{ success: false, error, hint }` for a refusal rather than throwing: the
 * dialog shows the platform's own words beside the field, and a rejected password is
 * not a network failure.
 */
export async function testSocialAccount(input: Record<string, unknown>): Promise<SocialAccountTestResult> {
  return api<SocialAccountTestResult>('/api/social/accounts/test', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** Connect an account. The server verifies it first, so a refusal throws. */
export async function connectSocialAccount(input: Record<string, unknown>): Promise<SocialAccount> {
  const account = await api<SocialAccount>('/api/social/accounts', {
    method: 'POST',
    // Stamped here, at the one creator, so every caller gets the same rule: the account belongs to the
    // project that was in scope when it was connected. `updateSocialAccount` never sends it.
    body: JSON.stringify({ projectId: projectIdForCreate(), ...input }),
  });
  await refreshAccounts();
  return account;
}

/** Patch an account (name, handle, instance, the switch, a replacement secret). */
export async function updateSocialAccount(id: string, patch: Record<string, unknown>): Promise<SocialAccount> {
  const account = await api<SocialAccount>(`/api/social/accounts/${id}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
  await refreshAccounts();
  return account;
}

/** Disconnect an account. */
export async function removeSocialAccount(id: string): Promise<void> {
  await api<boolean>(`/api/social/accounts/${id}`, { method: 'DELETE' });
  await refreshAccounts();
}

/**
 * Every post, newest first.
 *
 * Read whole, like the account list: a queue is tens of rows, and the composer, the card and the
 * summary all need the same list. The server sorts it, so the client cannot disagree with it.
 */
export function useSocialPosts() {
  return useQuery({
    queryKey: socialKeys.posts,
    queryFn: () => api<SocialPost[]>('/api/social/posts'),
  });
}

/**
 * The inbound feed.
 *
 * Read whole for the same reason the posts are: a feed is tens of rows, the tab strip's unread count
 * and the KPI row both need the list, and the server already sorted it.
 */
export function useSocialInbox() {
  return useQuery({
    queryKey: socialKeys.inbound,
    queryFn: () => api<SocialInboundItem[]>('/api/social/inbox'),
  });
}

/**
 * Pull every enabled account now.
 *
 * Answers one result per account rather than throwing on a partial failure, because a sync where one
 * mailbox was down still brought in the others — and the caller reports that row by row.
 */
export async function syncSocialAccounts(): Promise<SocialSyncResult[]> {
  const results = await api<SocialSyncResult[]>('/api/social/sync', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  await queryClient.invalidateQueries({ queryKey: socialKeys.inbound });
  await queryClient.invalidateQueries({ queryKey: socialKeys.summary });
  // A pass can mark an account `needs_reauth`, and it re-reads engagement on published posts.
  await queryClient.invalidateQueries({ queryKey: socialKeys.accounts });
  await queryClient.invalidateQueries({ queryKey: socialKeys.posts });
  // The figures are built from the snapshots and engagement a pass just wrote, so the Analytics tab
  // must not keep showing the numbers from before it.
  await queryClient.invalidateQueries({ queryKey: socialKeys.analytics });
  return results;
}

/** Mark one item read (or unread). */
export async function setInboundRead(id: string, read: boolean): Promise<SocialInboundItem> {
  const item = await api<SocialInboundItem>(`/api/social/inbox/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ read }),
  });
  await queryClient.invalidateQueries({ queryKey: socialKeys.inbound });
  await queryClient.invalidateQueries({ queryKey: socialKeys.summary });
  return item;
}

/**
 * The Analytics tab's one read.
 *
 * The window is part of the key, so switching 30 → 90 days is a separate cache entry rather than a
 * refetch that briefly shows the old numbers under the new heading.
 *
 * `enabled` matters: the panel opens on Accounts, and this payload is built from four collections on
 * every request — so it is read when the tab is actually open, not on every visit to the panel.
 */
export function useSocialAnalytics(windowDays: number, enabled = true) {
  return useQuery({
    queryKey: [...socialKeys.analytics, windowDays],
    queryFn: () => api<SocialAnalytics>(`/api/social/analytics?window=${windowDays}`),
    enabled,
  });
}

/** Refresh what a post write can change: the list, the queue depth, and the item it answered. */
async function refreshPosts(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: socialKeys.posts });
  await queryClient.invalidateQueries({ queryKey: socialKeys.summary });
  // A publish can mark an account `needs_reauth`, which the cards and the KPI row both read.
  await queryClient.invalidateQueries({ queryKey: socialKeys.accounts });
  // A reply stamps `repliedAt` on the inbound item, so the feed's "awaiting a reply" figure moves.
  await queryClient.invalidateQueries({ queryKey: socialKeys.inbound });
}

/** Save a post — a draft when it carries no time, a queued one when it does. Saving never publishes. */
export async function createSocialPost(input: Record<string, unknown>): Promise<SocialPost> {
  const post = await api<SocialPost>('/api/social/posts', { method: 'POST', body: JSON.stringify(input) });
  await refreshPosts();
  return post;
}

/** Edit a post. A published post is a record of something that happened, so this cannot recall it. */
export async function updateSocialPost(id: string, input: Record<string, unknown>): Promise<SocialPost> {
  const post = await api<SocialPost>(`/api/social/posts/${id}`, { method: 'PUT', body: JSON.stringify(input) });
  await refreshPosts();
  return post;
}

/** Delete a post. Nothing published is affected — that is the network's copy, not ours. */
export async function deleteSocialPost(id: string): Promise<void> {
  await api<boolean>(`/api/social/posts/${id}`, { method: 'DELETE' });
  await refreshPosts();
}

/**
 * Publish a post now.
 *
 * The server answers with the row whatever happened — `partial` included — so the caller reads the
 * outcome rather than assuming success. A refusal (already out, already in flight) throws an
 * `ApiError` with the server's own sentence.
 */
export async function publishSocialPost(id: string): Promise<SocialPost> {
  const post = await api<SocialPost>(`/api/social/posts/${id}/publish`, { method: 'POST', body: JSON.stringify({}) });
  await refreshPosts();
  return post;
}

/**
 * X, step one: turn the consumer key/secret into an authorisation URL.
 *
 * The `pending` string is opaque and **encrypted** — it carries the request-token secret the second
 * step needs, so the browser never holds that secret in the clear and the server keeps no state.
 */
export async function authorizeX(input: { clientId: string; clientSecret: string }): Promise<{
  url: string;
  pending: string;
}> {
  return api<{ url: string; pending: string }>('/api/social/x/authorize', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** X, step two: trade the PIN for a token pair. The server verifies and stores the account. */
export async function completeX(input: { pending: string; pin: string; name?: string }): Promise<SocialAccount> {
  const account = await api<SocialAccount>('/api/social/x/complete', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  await refreshAccounts();
  return account;
}
