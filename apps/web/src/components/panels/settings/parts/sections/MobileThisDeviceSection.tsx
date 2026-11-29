import { useMemo } from 'react';
import type { ApiTokenSummary } from '@lofiaistudio/shared';
import { useAppDialog } from '@/components/ui/dialog';
import { relativeTime } from '@/components/ui/feedback';
import { useMobileDevices, useRevokeMobileDevice } from '@/lib/queries/mobile';
import { getAuthToken } from '@/lib/authToken';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { useAuthStore } from '@/stores/authStore';
import { forgetStudio, isDeviceToken } from '@/mobile/session';
import { MOBILE_ROWS } from '../../settingsCatalog';
import { SettingsRow } from '../SettingsRow';
import { SettingsSectionCard } from '../SettingsSectionCard';
import type { SettingsSectionProps } from '../../types';

const row = (id: string) => MOBILE_ROWS.find((entry) => entry.id === id)!;

/**
 * Mobile access, from the phone's side.
 *
 * The browser card pairs a device and shows LAN addresses; that is the wrong question once
 * you are *on* the device. This card answers the three that matter here: which Studio, which
 * account, and which pairing this app is using. A device token can be **unpaired** (revoked
 * through the same `/api/mobile/devices/:id` route the computer uses) or merely forgotten;
 * a password session can be signed out. The raw token is never shown.
 *
 * The pairing identity is the name plus the token prefix the Users panel already lists, and
 * the short token id for support. No new server endpoint was needed: the app knows its own
 * token, so it can match its prefix against `GET /api/mobile/devices`.
 */
export function MobileThisDeviceSection({ visibleRows }: Pick<SettingsSectionProps, 'visibleRows'>) {
  const origin = getStudioOrigin();
  const token = getAuthToken();
  const deviceToken = isDeviceToken(token);
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const devices = useMobileDevices();
  const revoke = useRevokeMobileDevice();
  const { dialog, confirm } = useAppDialog();

  const device = useMemo<ApiTokenSummary | undefined>(
    () =>
      deviceToken && token && !devices.isError
        ? devices.data?.find((entry) => token.startsWith(entry.prefix))
        : undefined,
    [deviceToken, token, devices.data, devices.isError],
  );

  const unpair = async () => {
    if (!device) return;
    const confirmed = await confirm({
      title: 'Unpair this device?',
      message: `The Studio will revoke “${device.name}”. This app will return to the connect screen, and you will need a new token (or a sign-in) to connect again.`,
      confirmLabel: 'Unpair',
      danger: true,
    });
    if (!confirmed) return;
    revoke.mutate(device.id, { onSuccess: () => void forgetStudio() });
  };

  const disconnect = async () => {
    const session = !deviceToken;
    const confirmed = await confirm({
      title: session ? 'Sign out?' : 'Disconnect from the Studio?',
      message: session
        ? 'This app will sign out, forget the Studio address and return to the connect screen.'
        : 'This app will forget the address and credential. The paired token stays valid on the Studio until you revoke it.',
      confirmLabel: session ? 'Sign out' : 'Disconnect',
      danger: true,
    });
    if (!confirmed) return;
    if (session) await logout();
    await forgetStudio();
  };

  const badge = device ? 'Paired' : deviceToken ? 'Token' : token ? 'Session' : 'No credential';

  return (
    <SettingsSectionCard id="mobile" title="Mobile access" badge={badge} badgeTone={device ? 'ok' : 'muted'}>
      {dialog}

      <SettingsRow
        id={row('mobile-device').id}
        label={row('mobile-device').label}
        description={row('mobile-device').description}
        visible={visibleRows.has(row('mobile-device').id)}
      >
        <div className="flex max-w-[520px] flex-col items-end gap-1 text-right text-xs text-[var(--text-2)]">
          <span className="flex flex-wrap items-center justify-end gap-2">
            <span className="text-[var(--text-3)]">Studio</span>
            <code className="rounded bg-[var(--bg-3)] px-2 py-1 font-mono text-[11.5px] text-[var(--text-0)]">
              {origin ?? 'Not connected'}
            </code>
          </span>
          <span>{user ? `${user.name} · ${user.email}` : 'Signed in to this Studio'}</span>

          {devices.isLoading ? (
            <span className="text-[var(--text-3)]">Reading this device’s pairing…</span>
          ) : devices.isError ? (
            <span role="status" className="text-[var(--amber)]">
              Could not read this device’s pairing.
            </span>
          ) : device ? (
            <>
              <span className="font-semibold text-[var(--text-0)]">Paired as {device.name}</span>
              <span className="flex flex-wrap items-center justify-end gap-1.5">
                <code className="rounded bg-[var(--bg-3)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                  {device.prefix}…
                </code>
                <span className="font-mono text-[11px] text-[var(--text-3)]" title={device.id}>
                  pairing {device.id.slice(0, 8)}
                </span>
              </span>
              <span className="text-[11px] text-[var(--text-3)]">
                paired {relativeTime(device.createdAt)}
                {device.lastUsedAt ? ` · last used ${relativeTime(device.lastUsedAt)}` : ' · never used'}
              </span>
            </>
          ) : deviceToken ? (
            <span>Personal API token — not created by the mobile pairing flow.</span>
          ) : token ? (
            <span>Signed in with a password session.</span>
          ) : (
            <span>No credential is stored on this device.</span>
          )}
        </div>
      </SettingsRow>

      <SettingsRow
        id={row('mobile-unpair').id}
        label={row('mobile-unpair').label}
        description={row('mobile-unpair').description}
        visible={visibleRows.has(row('mobile-unpair').id)}
      >
        <div className="flex flex-col items-end gap-2">
          <div className="flex flex-wrap items-center justify-end gap-2">
            {device && (
              <button
                type="button"
                disabled={revoke.isPending}
                onClick={() => void unpair()}
                className="inline-flex h-7 cursor-pointer items-center rounded-md border border-[rgba(239,68,68,0.35)] bg-[rgba(239,68,68,0.12)] px-2.5 text-xs font-semibold text-[var(--red)] transition-colors hover:bg-[rgba(239,68,68,0.18)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {revoke.isPending ? 'Unpairing…' : 'Unpair'}
              </button>
            )}
            <button
              type="button"
              disabled={revoke.isPending}
              onClick={() => void disconnect()}
              className="inline-flex h-7 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {deviceToken ? 'Disconnect' : 'Sign out'}
            </button>
          </div>

          {deviceToken && !device && !devices.isLoading && !devices.isError && (
            <span className="max-w-[320px] text-right text-[11px] leading-[1.5] text-[var(--text-3)]">
              This token is not in the mobile pairing list. Revoke it in Users → Sessions &amp; tokens on the computer.
            </span>
          )}

          {revoke.isError && (
            <p role="alert" className="max-w-[320px] text-right text-[11px] leading-[1.5] text-[var(--red)]">
              {revoke.error instanceof Error ? revoke.error.message : 'Unpairing failed.'}
            </p>
          )}
        </div>
      </SettingsRow>

      <p className="pt-2 text-[11.5px] leading-[1.6] text-[var(--text-3)]">
        To pair another device, open Settings → Mobile access on the computer. <strong>Unpair</strong> revokes this
        app’s token; <strong>Disconnect</strong> only forgets the Studio on this device.
      </p>
    </SettingsSectionCard>
  );
}
