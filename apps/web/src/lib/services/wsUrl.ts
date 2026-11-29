import { getAuthToken } from '../authToken';
import { getStudioOrigin } from '../studioOrigin';
import { getTransportToken } from '../transportToken';
import { studioWebSocketUrl } from '../studioUrl';

/**
 * URL for the app's own `/ws` endpoint.
 *
 * The upgrade request carries two unrelated secrets, and browsers cannot set
 * headers on a WebSocket, so both ride in the query string:
 * - `token` — the user's session (or the paired `lofi_` token in the shell);
 * - `launchToken` — the launcher's transport token, only when one exists.
 *
 * The base is the configured Studio origin in the native shell, because the socket must
 * go to the computer rather than to the bundled asset server. On the web/PWA there is no
 * configured origin, so it falls back to the document's own host exactly as before.
 *
 * Kept in one place because three services open sockets and a missing token is a
 * silent failure: the server just closes the connection.
 */
export function webSocketUrl(): string {
  const params = new URLSearchParams();
  const session = getAuthToken();
  if (session) params.set('token', session);
  const launch = getTransportToken();
  if (launch) params.set('launchToken', launch);

  const fallback = typeof window === 'undefined' ? 'http://localhost' : window.location.origin;
  return studioWebSocketUrl(getStudioOrigin(), fallback, params);
}
