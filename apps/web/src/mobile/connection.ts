import { studioApiUrl } from '@/lib/studioUrl';

/**
 * Is the Studio answering right now?
 *
 * `/health` is the one route that is both token-exempt and CORS-allowed for the shell
 * (`services/apiCors.ts`), so the banner can ask it without a credential and without
 * disturbing the auth flow. Any non-2xx or network failure is "unreachable"; the banner
 * retries, and the next poll clears it.
 */
export async function isStudioReachable(origin: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const response = await fetchImpl(studioApiUrl(origin, '/health'), { cache: 'no-store' });
    return response.ok;
  } catch {
    return false;
  }
}
