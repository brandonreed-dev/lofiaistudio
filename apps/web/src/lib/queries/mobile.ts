import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiTokenSummary, MobileHostInfo, MobilePairing } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * Mobile access: where a phone can reach this Studio, and the pairing that lets it.
 *
 * Server state, like every other read here. The host read answers even when pairing is
 * impossible — `pairable` carries the reason — so the card can explain itself instead of
 * rendering a disabled button that says nothing.
 */

export const mobileKeys = {
  host: ['mobile', 'host'] as const,
  devices: ['mobile', 'devices'] as const,
};

/** Where a device can reach this Studio, and whether it can be paired yet. */
export function useMobileHost() {
  return useQuery({
    queryKey: mobileKeys.host,
    queryFn: () => api<MobileHostInfo>('/api/mobile/host'),
  });
}

/**
 * Pair one device: mints a `lofi_` token for the signed-in user.
 *
 * The response is the only time the raw token exists in the browser, so the caller shows it
 * once and never stores it — a paired phone pastes it into its own sign-in screen (or, in the
 * Capacitor shell, into the keychain).
 */
export function usePairDevice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (name: string) =>
      api<MobilePairing>('/api/mobile/pair', { method: 'POST', body: JSON.stringify({ name }) }),
    onSuccess: () => {
      // The host read does not change, but a re-read keeps the card's state honest after a
      // credential was minted (a revoked-then-paired account, for instance).
      void queryClient.invalidateQueries({ queryKey: mobileKeys.host });
      void queryClient.invalidateQueries({ queryKey: mobileKeys.devices });
    },
  });
}

/** The devices this account has paired, so a restart does not hide them. */
export function useMobileDevices() {
  return useQuery({
    queryKey: mobileKeys.devices,
    queryFn: () => api<ApiTokenSummary[]>('/api/mobile/devices'),
  });
}

/** Revoke one paired device (the token is a normal personal API token). */
export function useRevokeMobileDevice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (tokenId: string) =>
      api<{ id: string; revoked: boolean }>(`/api/mobile/devices/${tokenId}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: mobileKeys.devices });
      void queryClient.invalidateQueries({ queryKey: mobileKeys.host });
    },
  });
}
