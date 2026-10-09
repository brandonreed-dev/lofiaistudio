import { getAuthToken } from '../authToken';
import { getTransportToken } from '../transportToken';

/**
 * URL for the app's own `/ws` endpoint.
 *
 * The upgrade request carries two unrelated secrets, and browsers cannot set
 * headers on a WebSocket, so both ride in the query string:
 * - `token` — the user's session, only when auth is enforced;
 * - `launchToken` — the launcher's transport token, always (the server closes a
 *   socket without it).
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

  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const query = params.toString();
  return `${protocol}://${window.location.host}/ws${query ? `?${query}` : ''}`;
}
