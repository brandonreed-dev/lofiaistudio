import { newId } from '@lofiaistudio/shared';
import { randomBytes } from 'crypto';
import type { ApiToken, ApiTokenScope, ApiTokenSummary, CreatedApiToken } from '@lofiaistudio/shared';
import { apiTokenRepository } from '../repositories/index.js';
import { hashToken } from './tokenHash.js';

/**
 * Personal API tokens.
 *
 * The same hash-at-rest rule as sessions (`hashToken`), with three differences that matter:
 *
 * - **A recognisable format.** Every token starts with `lofi_`, so `requireAuth` can tell a token
 *   from a session without trying both, and a leaked string is identifiable in a log or a repo.
 * - **A stored prefix.** `lofi_3f9a…` lets the Tokens list name a key it can never show again.
 * - **A throttled `lastUsedAt`.** Writing on every request would turn each API call into a store
 *   write; a minute is fine for a "last used" column and costs one write per active minute.
 *
 * Scopes are enforced in `requireAuth`, not here: `read` refuses a mutating request, `write` allows
 * everything the owning user could do with a session.
 */

/** How long a token may sit idle between `lastUsedAt` writes. */
const LAST_USED_RESOLUTION_MS = 60_000;

/** Anything shorter would make the prefix useless for telling two keys apart. */
const PREFIX_LENGTH = 12;

export const API_TOKEN_PREFIX = 'lofi_';

/** The scopes a request may ask for; anything else is a client bug, not a stored value. */
export const API_TOKEN_SCOPES: ApiTokenScope[] = ['read', 'write'];

export interface CreateApiTokenOptions {
  userId: string;
  name: string;
  scopes: ApiTokenScope[];
  /** ISO timestamp. Omitted means the token does not expire. */
  expiresAt?: string;
  /** Marks a token minted by the mobile pairing flow. */
  kind?: 'mobile';
}

/**
 * Mint a token. The raw value is returned **once**, here, and never stored.
 */
export function createApiToken(options: CreateApiTokenOptions): CreatedApiToken {
  const raw = `${API_TOKEN_PREFIX}${randomBytes(24).toString('base64url')}`;
  const token: ApiToken = {
    id: newId(),
    userId: options.userId,
    name: options.name,
    prefix: raw.slice(0, PREFIX_LENGTH),
    tokenHash: hashToken(raw),
    scopes: options.scopes.length > 0 ? options.scopes : ['read'],
    ...(options.kind ? { kind: options.kind } : {}),
    createdAt: new Date().toISOString(),
    ...(options.expiresAt ? { expiresAt: options.expiresAt } : {}),
  };
  apiTokenRepository.add(token);
  return { token: raw, summary: toApiTokenSummary(token) };
}

/**
 * Resolve a presented token to a live record.
 *
 * Expired and revoked tokens resolve to nothing, and an expired row is revoked on the way out so
 * the Tokens list cannot show a key as active that the server has already stopped honouring.
 */
export function getApiTokenByToken(raw: string | undefined): ApiToken | undefined {
  if (!raw?.startsWith(API_TOKEN_PREFIX)) return undefined;
  const hash = hashToken(raw);
  const record = apiTokenRepository.list().find((token) => token.tokenHash === hash);
  if (!record || record.revokedAt) return undefined;
  if (record.expiresAt && Date.parse(record.expiresAt) <= Date.now()) {
    revokeApiToken(record.id);
    return undefined;
  }
  return record;
}

/** Record a successful use, at minute resolution (see the class note). */
export function touchApiToken(record: ApiToken): void {
  const last = record.lastUsedAt ? Date.parse(record.lastUsedAt) : 0;
  if (Date.now() - last < LAST_USED_RESOLUTION_MS) return;
  apiTokenRepository.update(record.id, { lastUsedAt: new Date().toISOString() });
}

export function revokeApiToken(tokenId: string): boolean {
  return apiTokenRepository.update(tokenId, { revokedAt: new Date().toISOString() }) !== undefined;
}

/** Revoke every live token for a user (password change, reset, account disabled). */
export function revokeAllApiTokens(userId: string): number {
  const revokedAt = new Date().toISOString();
  let count = 0;
  for (const token of apiTokenRepository.list()) {
    if (token.userId === userId && !token.revokedAt) {
      apiTokenRepository.update(token.id, { revokedAt });
      count += 1;
    }
  }
  return count;
}

/** A user's live tokens, newest first. Revoked and expired rows are not listed. */
export function listApiTokensForUser(userId: string): ApiTokenSummary[] {
  const now = Date.now();
  return apiTokenRepository
    .list()
    .filter(
      (token) => token.userId === userId && !token.revokedAt && (!token.expiresAt || Date.parse(token.expiresAt) > now),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(toApiTokenSummary);
}

/**
 * A token's public shape: an explicit pick, so adding a credential-derived field to `ApiToken`
 * cannot start leaking through a spread.
 */
export function toApiTokenSummary(token: ApiToken): ApiTokenSummary {
  return {
    id: token.id,
    userId: token.userId,
    name: token.name,
    prefix: token.prefix,
    scopes: [...token.scopes],
    ...(token.kind ? { kind: token.kind } : {}),
    createdAt: token.createdAt,
    ...(token.lastUsedAt ? { lastUsedAt: token.lastUsedAt } : {}),
    ...(token.expiresAt ? { expiresAt: token.expiresAt } : {}),
  };
}

/** Whether a token may make this request. Only `read` restricts anything. */
export function scopeAllows(scopes: ApiTokenScope[], method: string): boolean {
  if (scopes.includes('write')) return true;
  return method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
}
