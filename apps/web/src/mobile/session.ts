import { clearAuthToken, getAuthToken } from '@/lib/authToken';
import { queryClient } from '@/lib/queryClient';
import { clearStudioOrigin } from '@/lib/studioOrigin';
import { clearSecureAuthToken } from './secureStore';

/**
 * A paired device token is recognisable by the server's `lofi_` prefix; a password session
 * is an opaque session token. The shell needs the distinction because only the device token
 * can be revoked through `/api/mobile/devices/:id`; a session ends through `/api/auth/logout`.
 */
export function isDeviceToken(token: string | null = getAuthToken()): boolean {
  return Boolean(token?.startsWith('lofi_'));
}

/**
 * Forget the Studio and return to the connect screen.
 *
 * Clearing the origin makes the next `MobileShell` mount show `ConnectCard`; clearing the
 * token removes the credential from both the synchronous mirror and (through the registered
 * sink) the Keychain. The query cache is dropped because every one of its entries belongs to
 * that Studio. The reload is injectable so the decision can be tested without a navigation.
 *
 * This does **not** revoke anything on the server: a paired token stays valid until it is
 * unpaired in the card (or on the computer), and a session stays valid until sign-out.
 */
export async function forgetStudio(reload: () => void = () => window.location.reload()): Promise<void> {
  clearAuthToken();
  // The reload must not beat the platform removal: on the next launch the bootstrap would
  // otherwise hydrate the token this action just forgot.
  await clearSecureAuthToken();
  clearStudioOrigin();
  queryClient.clear();
  reload();
}
