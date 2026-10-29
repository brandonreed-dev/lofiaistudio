import { safeFetch } from '../ssrfGuard.js';
import { refusalFromStatus, readJsonObject, SocialApiError } from './errors.js';

/**
 * The Bluesky (AT Protocol) client.
 *
 * **Why Bluesky is the first platform that works.** Signing in needs a handle and an
 * **app password**, and nothing else: no OAuth app to register, no redirect URI to
 * publish, no review to pass. That is the whole reason it is reachable from a
 * loopback-only build while Meta, LinkedIn and TikTok are not.
 *
 * **Transport.** `fetchImpl` is injectable and defaults to `safeFetch`, so
 * production traffic goes through the SSRF guard — the PDS address is user-supplied
 * for a self-hosted account — and every test drives the real request shape without
 * touching the network (`docs/context/testing.md`).
 */

const DEFAULT_PDS = 'https://bsky.social';

/** How long a single call may take before it is reported as a timeout. */
const REQUEST_TIMEOUT_MS = 20_000;

export type SocialFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface BlueskyDeps {
  /** Injected in tests; `safeFetch` in production. */
  fetchImpl?: SocialFetch;
}

/** A signed-in Bluesky session. */
export interface BlueskySession {
  accessJwt: string;
  refreshJwt: string;
  /** The account's decentralised identifier — the stable `externalId`. */
  did: string;
  handle: string;
}

export interface BlueskyProfile {
  did: string;
  handle: string;
  /** Absent when the platform does not report it — never defaulted to `0`. */
  followersCount?: number;
  followsCount?: number;
  postsCount?: number;
}

/** One notification/mention Bluesky reports for the signed-in account. */
export interface BlueskyInbound {
  /** The notification's own id — the dedupe key. */
  id: string;
  /** `app.bsky.feed.post` for a reply, `app.bsky.feed.like` for a like. */
  reason: string;
  author: string;
  authorHandle: string;
  text: string;
  indexedAt: string;
  url?: string;
  /** The thread the item sits in, taken from the record — what makes a threaded reply possible. */
  replyTo?: { root: { uri: string; cid: string }; parent: { uri: string; cid: string } };
}

/** Engagement for one post, as Bluesky reports it. */
export interface BlueskyEngagement {
  likes: number;
  replies: number;
  reposts: number;
}

/** The PDS base URL, normalised and without a trailing slash. */
export function blueskyBase(pdsUrl?: string): string {
  const raw = (pdsUrl ?? '').trim() || DEFAULT_PDS;
  return raw.replace(/\/+$/, '');
}

/**
 * Call the PDS and decode the answer.
 *
 * A non-2xx becomes a `SocialApiError` through the shared status mapping — the same one the
 * Reddit client uses, so "401 means check the credential" is decided once. A transport failure
 * is `unreachable`; an abort is `timeout`.
 */
async function call<T>(deps: BlueskyDeps, pdsUrl: string | undefined, path: string, init: RequestInit): Promise<T> {
  const transport = deps.fetchImpl ?? safeFetch;
  const url = `${blueskyBase(pdsUrl)}${path}`;

  let response: Response;
  try {
    response = await transport(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'TimeoutError';
    throw new SocialApiError(
      aborted ? 'Bluesky did not answer in time.' : `Bluesky could not be reached: ${errorMessage(error)}`,
      aborted ? 'timeout' : 'unreachable',
    );
  }

  const payload = await readJsonObject(response);
  if (response.ok) return payload as T;

  const platformMessage = typeof payload.message === 'string' ? payload.message : undefined;
  throw refusalFromStatus(response.status, platformMessage, 'Bluesky');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Sign in with a handle and an app password.
 *
 * This is the "Test connection" step as well as the save step: it is the only call
 * that proves the credentials work, and it returns the DID the account is stored
 * against.
 */
export async function blueskyCreateSession(
  deps: BlueskyDeps,
  credentials: { handle: string; appPassword: string; pdsUrl?: string },
): Promise<BlueskySession> {
  const handle = credentials.handle.trim().replace(/^@/, '');
  if (!handle || !credentials.appPassword.trim()) {
    throw new SocialApiError('A handle and an app password are both required.', 'invalid-credentials');
  }

  const payload = await call<Record<string, unknown>>(
    deps,
    credentials.pdsUrl,
    '/xrpc/com.atproto.server.createSession',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: handle, password: credentials.appPassword.trim() }),
    },
  );

  const accessJwt = typeof payload.accessJwt === 'string' ? payload.accessJwt : '';
  const refreshJwt = typeof payload.refreshJwt === 'string' ? payload.refreshJwt : '';
  const did = typeof payload.did === 'string' ? payload.did : '';
  const resolvedHandle = typeof payload.handle === 'string' ? payload.handle : handle;
  if (!accessJwt || !did) {
    throw new SocialApiError('Bluesky signed in without returning a session.', 'refused');
  }
  return { accessJwt, refreshJwt, did, handle: resolvedHandle };
}

/** An account's public profile, which is where the follower count comes from. */
export async function blueskyGetProfile(
  deps: BlueskyDeps,
  request: { actor: string; pdsUrl?: string; accessJwt?: string },
): Promise<BlueskyProfile> {
  const query = new URLSearchParams({ actor: request.actor });
  const headers: Record<string, string> = {};
  if (request.accessJwt) headers.Authorization = `Bearer ${request.accessJwt}`;

  const payload = await call<Record<string, unknown>>(
    deps,
    request.pdsUrl,
    `/xrpc/app.bsky.actor.getProfile?${query.toString()}`,
    { method: 'GET', headers },
  );

  return {
    did: typeof payload.did === 'string' ? payload.did : request.actor,
    handle: typeof payload.handle === 'string' ? payload.handle : request.actor,
    ...count('followersCount', payload.followersCount),
    ...count('followsCount', payload.followsCount),
    ...count('postsCount', payload.postsCount),
  };
}

/** Build a `{ key: number }` patch part, leaving the key absent when unreported. */
function count<K extends string>(key: K, value: unknown): Partial<Record<K, number>> {
  return typeof value === 'number' && Number.isFinite(value) ? ({ [key]: value } as Record<K, number>) : {};
}

/**
 * Publish one post.
 *
 * `createdAt` is sent explicitly rather than left to the platform: the record's own
 * timestamp is what the feed orders by, and a post queued overnight should carry the
 * time it was published.
 */
export async function blueskyPublishPost(
  deps: BlueskyDeps,
  request: {
    did: string;
    accessJwt: string;
    text: string;
    pdsUrl?: string;
    /** The item being answered, when this is a reply. */
    replyTo?: { uri: string; cid: string; rootUri?: string; rootCid?: string };
    createdAt?: string;
  },
): Promise<{ uri: string; cid: string }> {
  const record: Record<string, unknown> = {
    $type: 'app.bsky.feed.post',
    text: request.text,
    createdAt: request.createdAt ?? new Date().toISOString(),
  };

  if (request.replyTo) {
    const rootUri = request.replyTo.rootUri ?? request.replyTo.uri;
    const rootCid = request.replyTo.rootCid ?? request.replyTo.cid;
    record.reply = {
      root: { uri: rootUri, cid: rootCid },
      parent: { uri: request.replyTo.uri, cid: request.replyTo.cid },
    };
  }

  const payload = await call<Record<string, unknown>>(deps, request.pdsUrl, '/xrpc/com.atproto.repo.createRecord', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${request.accessJwt}` },
    body: JSON.stringify({ repo: request.did, collection: 'app.bsky.feed.post', record }),
  });

  const uri = typeof payload.uri === 'string' ? payload.uri : '';
  const cid = typeof payload.cid === 'string' ? payload.cid : '';
  if (!uri) throw new SocialApiError('Bluesky accepted the post but returned no record id.', 'refused');
  return { uri, cid };
}

/** The public URL for an AT-URI, which is what the feed links to. */
export function blueskyPostUrl(handle: string, uri: string): string {
  const rkey = uri.split('/').pop() ?? '';
  return `https://bsky.app/profile/${handle}/post/${rkey}`;
}

/**
 * The account's recent notifications, which is the inbound feed.
 *
 * Bluesky has no "comments" endpoint: a reply arrives as a notification with
 * `reason: 'reply'`, a like as `'like'`. Only the conversational reasons become feed
 * items — a like is engagement, not something a person reads or answers.
 */
export async function blueskyListInbound(
  deps: BlueskyDeps,
  request: { accessJwt: string; pdsUrl?: string; limit?: number },
): Promise<BlueskyInbound[]> {
  const query = new URLSearchParams({ limit: String(request.limit ?? 50) });
  const payload = await call<Record<string, unknown>>(
    deps,
    request.pdsUrl,
    `/xrpc/app.bsky.notification.listNotifications?${query.toString()}`,
    { method: 'GET', headers: { Authorization: `Bearer ${request.accessJwt}` } },
  );

  const raw = Array.isArray(payload.notifications) ? payload.notifications : [];
  return raw.flatMap((entry) => toInbound(entry));
}

/** Project one notification into a feed item, or nothing when it is not conversational. */
function toInbound(entry: unknown): BlueskyInbound[] {
  if (!entry || typeof entry !== 'object') return [];
  const row = entry as Record<string, unknown>;
  const reason = typeof row.reason === 'string' ? row.reason : '';
  // A like or a follow is engagement, not a message: there is nothing to read or answer.
  if (reason !== 'reply' && reason !== 'mention' && reason !== 'quote') return [];

  const author = (row.author ?? {}) as Record<string, unknown>;
  const record = (row.record ?? {}) as Record<string, unknown>;
  const id = typeof row.uri === 'string' ? row.uri : '';
  const text = typeof record.text === 'string' ? record.text : '';
  if (!id || !text) return [];

  const handle = typeof author.handle === 'string' ? author.handle : 'unknown';
  const postUrl = typeof row.uri === 'string' ? blueskyPostUrl(handle, row.uri) : undefined;

  return [
    {
      id,
      reason,
      author: typeof author.displayName === 'string' && author.displayName ? author.displayName : handle,
      authorHandle: handle,
      text,
      indexedAt: typeof row.indexedAt === 'string' ? row.indexedAt : new Date().toISOString(),
      ...(postUrl ? { url: postUrl } : {}),
      ...threadRefs(record),
    },
  ];
}

/**
 * The `reply` refs inside a post record, or nothing.
 *
 * AT Protocol names the thread twice — `root` and `parent` — and both ends need a uri *and* a cid, so
 * a half-reported reference is dropped rather than stored: a reply built from a missing cid is
 * rejected by the PDS, which would look like a failure of ours rather than of the data.
 */
function threadRefs(record: Record<string, unknown>): Pick<BlueskyInbound, 'replyTo'> {
  const reply = (record.reply ?? {}) as Record<string, unknown>;
  const root = ref(reply.root);
  const parent = ref(reply.parent);
  return root && parent ? { replyTo: { root, parent } } : {};
}

/** One `{ uri, cid }` pair, when both halves are non-empty strings. */
function ref(value: unknown): { uri: string; cid: string } | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const row = value as Record<string, unknown>;
  const uri = typeof row.uri === 'string' ? row.uri : '';
  const cid = typeof row.cid === 'string' ? row.cid : '';
  return uri && cid ? { uri, cid } : undefined;
}

/**
 * Engagement for a set of posts: likes, replies and reposts, as the platform
 * reports them.
 *
 * `app.bsky.feed.getPosts` returns the three counts together, so one call covers the
 * three numbers the analytics card shows — and any the platform omits stay `0`
 * because an absent engagement count really is an empty count, unlike an absent
 * *audience* count.
 */
export async function blueskyGetEngagement(
  deps: BlueskyDeps,
  request: { uris: string[]; pdsUrl?: string; accessJwt?: string },
): Promise<Map<string, BlueskyEngagement>> {
  const result = new Map<string, BlueskyEngagement>();
  if (request.uris.length === 0) return result;

  const query = new URLSearchParams();
  for (const uri of request.uris.slice(0, 25)) query.append('uris', uri);
  const headers: Record<string, string> = {};
  if (request.accessJwt) headers.Authorization = `Bearer ${request.accessJwt}`;

  const payload = await call<Record<string, unknown>>(
    deps,
    request.pdsUrl,
    `/xrpc/app.bsky.feed.getPosts?${query.toString()}`,
    { method: 'GET', headers },
  );

  const posts = Array.isArray(payload.posts) ? payload.posts : [];
  for (const post of posts) {
    if (!post || typeof post !== 'object') continue;
    const row = post as Record<string, unknown>;
    const uri = typeof row.uri === 'string' ? row.uri : '';
    if (!uri) continue;
    result.set(uri, {
      likes: numeric(row.likeCount),
      replies: numeric(row.replyCount),
      reposts: numeric(row.repostCount),
    });
  }
  return result;
}

/** A count the platform left out is `0`: no engagement is an empty count, not unknown data. */
function numeric(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}
