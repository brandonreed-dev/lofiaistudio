import type { AuthStatus } from '@lofiaistudio/shared';
import { parseStudioUrl, studioApiUrl } from '@/lib/studioUrl';

/**
 * What the connect screen learns about an address before it saves it.
 *
 * Three reads, in order, each answering a different question:
 * 1. `/health` — is anything there at all?
 * 2. `/api/auth/status` — is it a Studio, and does it have an account? (Both routes are
 *    token-exempt on the server, which is what makes this possible before sign-in.)
 * 3. `/api/auth/me` — only when a device token was pasted, so a typo is reported here
 *    rather than as a dashboard whose every request is a 401.
 *
 * The probe never throws: every failure becomes an `error` sentence the card can print.
 */
export interface StudioProbe {
  ok: boolean;
  /** The normalised origin when the address parsed; the raw input when it did not. */
  origin: string;
  health: boolean;
  status?: AuthStatus;
  error?: string;
}

interface Envelope<T> {
  success?: boolean;
  data?: T;
  error?: string;
}

async function readEnvelope<T>(response: Response): Promise<{ payload?: Envelope<T>; error?: string }> {
  let payload: Envelope<T>;
  try {
    payload = (await response.json()) as Envelope<T>;
  } catch {
    return { error: `The Studio answered ${response.status}, but not with JSON.` };
  }
  if (!response.ok || !payload.success) {
    return { error: payload.error ?? `The Studio answered ${response.status}.`, payload };
  }
  return { payload };
}

export async function probeStudio(address: string, token = ''): Promise<StudioProbe> {
  const parsed = parseStudioUrl(address);
  if (!parsed.ok) return { ok: false, origin: address.trim(), health: false, error: parsed.reason };
  const origin = parsed.origin;

  const unreachable = `No Studio answered at ${origin}. Check that it is running with LAN access and that the address is right.`;

  try {
    const health = await fetch(studioApiUrl(origin, '/health'), { cache: 'no-store' });
    if (!health.ok) {
      return { ok: false, origin, health: false, error: `The Studio answered ${health.status} at /health.` };
    }
  } catch {
    return { ok: false, origin, health: false, error: unreachable };
  }

  let status: AuthStatus;
  try {
    const response = await fetch(studioApiUrl(origin, '/api/auth/status'), { cache: 'no-store' });
    const { payload, error } = await readEnvelope<AuthStatus>(response);
    if (error || !payload?.data) {
      return { ok: false, origin, health: true, error: error ?? 'The Studio did not report its auth status.' };
    }
    status = payload.data;
  } catch {
    return {
      ok: false,
      origin,
      health: true,
      error: `The Studio answered /health but not /api/auth/status. ${unreachable}`,
    };
  }

  // Without a token the app's own sign-in page takes over; with one, verify it before it is
  // written to the Keychain.
  const trimmed = token.trim();
  if (trimmed && status.hasUsers) {
    try {
      const response = await fetch(studioApiUrl(origin, '/api/auth/me'), {
        headers: { Authorization: `Bearer ${trimmed}` },
        cache: 'no-store',
      });
      const { error } = await readEnvelope(response);
      if (error) {
        return { ok: false, origin, health: true, status, error: `The Studio refused that token: ${error}` };
      }
    } catch {
      return { ok: false, origin, health: true, status, error: 'The Studio could not check that token.' };
    }
  }

  return { ok: true, origin, health: true, status };
}
