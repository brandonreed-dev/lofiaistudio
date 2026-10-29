/**
 * The failure vocabulary the social clients share.
 *
 * The panel has to turn a platform's refusal into advice a person can act on, and
 * "fetch failed" is not that. Each client maps its platform's answer onto these
 * codes, and `socialPlatformHint` supplies the sentence — the
 * `normalizeEmailError` arrangement, for the same reason: the three Inbox failures
 * that looked alike and were not cost a support thread each.
 */

export type SocialErrorCode =
  'invalid-credentials' | 'unauthorized' | 'rate-limited' | 'unreachable' | 'timeout' | 'refused' | 'unknown';

export class SocialApiError extends Error {
  constructor(
    message: string,
    readonly code: SocialErrorCode,
    /** The platform's HTTP status, when there was one. */
    readonly status?: number,
  ) {
    super(message);
    this.name = 'SocialApiError';
  }
}

/** A sentence that says what to do about a code. */
export function socialPlatformHint(code: SocialErrorCode): string {
  switch (code) {
    case 'invalid-credentials':
      return 'Check the credentials against the platform’s own settings page. An app password is not your main password.';
    case 'unauthorized':
      return 'The saved sign-in is no longer valid. Reconnect the account.';
    case 'rate-limited':
      return 'The platform asked us to slow down. The next attempt will wait.';
    case 'unreachable':
      return 'The platform could not be reached. Check the instance address and this machine’s connection.';
    case 'timeout':
      return 'The platform did not answer in time. Try again.';
    case 'refused':
      return 'The platform refused the request. Its own wording is shown above.';
    case 'unknown':
      return 'The platform returned an answer this build does not recognise.';
  }
}

/** Normalise anything thrown into a `SocialApiError`, preserving its message. */
export function asSocialApiError(error: unknown): SocialApiError {
  if (error instanceof SocialApiError) return error;
  return new SocialApiError(error instanceof Error ? error.message : String(error), 'unknown');
}

/**
 * Map a non-2xx answer onto the code the panel needs.
 *
 * Shared by both clients so "401 means check the credential" is decided once: the first
 * version of the Bluesky client did this inline, and a second copy in the Reddit client is
 * exactly the drift this codebase keeps recording (`docs/refactor/05-duplication.md`).
 *
 * 403 is deliberately **not** folded into `invalid-credentials`: Reddit returns it for a
 * community that refuses submissions, and sending the user to re-paste a working password
 * would be a wild goose chase. It falls through to `refused`, carrying the platform's words.
 */
export function refusalFromStatus(status: number, message: string | undefined, platform: string): SocialApiError {
  if (status === 401) {
    return new SocialApiError(message ?? `${platform} refused the credential.`, 'invalid-credentials', status);
  }
  if (status === 429) {
    return new SocialApiError(message ?? `${platform} rate-limited this request.`, 'rate-limited', status);
  }
  return new SocialApiError(message ?? `${platform} refused the request (${status}).`, 'refused', status);
}

/** Read a JSON object body, tolerating an empty or non-JSON answer rather than throwing. */
export async function readJsonObject(response: Response): Promise<Record<string, unknown>> {
  try {
    const text = await response.text();
    if (!text) return {};
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** The message a platform put in its error body, when there is one. */
export function platformMessage(payload: Record<string, unknown>): string | undefined {
  return typeof payload.message === 'string' ? payload.message : undefined;
}
