import { useState } from 'react';
import type { MobilePairing } from '@lofiaistudio/shared';
import { Input } from '@/components/ui/input';
import { relativeTime } from '@/components/ui/feedback';
import { useMobileDevices, useMobileHost, usePairDevice, useRevokeMobileDevice } from '@/lib/queries/mobile';
import { MOBILE_ROWS } from '../../settingsCatalog';
import { pairingBlocker, pairingChecklist } from '../../mobileHelpers';
import { isMobileShell } from '@/mobile/shell';
import { MobileThisDeviceSection } from './MobileThisDeviceSection';
import { SettingsRow } from '../SettingsRow';
import { SettingsSectionCard } from '../SettingsSectionCard';
import { SettingsChip } from '../shared/SettingsBadges';
import type { SettingsSectionProps } from '../../types';

const row = (id: string) => MOBILE_ROWS.find((entry) => entry.id === id)!;

/**
 * The Mobile access section, chosen by the surface.
 *
 * The browser is where a device is paired; the packaged shell is where a device checks its
 * own pairing and can unpair itself. Both faces live under one Settings category and one
 * search catalogue.
 */
export function MobileSection({ visibleRows }: Pick<SettingsSectionProps, 'visibleRows'>) {
  return isMobileShell() ? (
    <MobileThisDeviceSection visibleRows={visibleRows} />
  ) : (
    <MobileStudioSection visibleRows={visibleRows} />
  );
}

/**
 * Mobile access, from the computer's side.
 *
 * The Studio's server cannot run on a phone, so this card is about **reaching** one: the LAN
 * address to open, and a device token that stands in for the launcher's per-launch secret
 * (which only ever exists on this machine). Everything the card cannot do is stated in the
 * server's own sentence — `pairable` + `reason` — rather than drawn as a disabled control.
 *
 * The token appears exactly once and is never stored here: it is a personal API token, so it
 * is listed and revoked in Users → Sessions & tokens, and this card says so instead of owning
 * a second copy of that list.
 */
function MobileStudioSection({ visibleRows }: Pick<SettingsSectionProps, 'visibleRows'>) {
  const host = useMobileHost();
  const pair = usePairDevice();
  const devices = useMobileDevices();
  const revoke = useRevokeMobileDevice();
  const [label, setLabel] = useState('');
  const [paired, setPaired] = useState<MobilePairing | null>(null);
  const [copied, setCopied] = useState<'url' | 'token' | null>(null);

  const blocker = pairingBlocker(host.data);

  /**
   * Copy with an honest fallback.
   *
   * `navigator.clipboard` only exists in a **secure context**, and the LAN link is plain HTTP —
   * so on the very device this card is for, the modern API is absent. When it is, nothing is
   * claimed: the note under the token says to copy the field by hand rather than a button that
   * silently does nothing.
   */
  const copy = async (value: string, which: 'url' | 'token') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(which);
    } catch {
      setCopied(null);
    }
  };

  return (
    <SettingsSectionCard
      id="mobile"
      title="Mobile access"
      badge={host.data?.lanMode ? 'LAN on' : 'LAN off'}
      badgeTone="muted"
    >
      <SettingsRow
        id={row('mobile-host').id}
        label={row('mobile-host').label}
        description={row('mobile-host').description}
        visible={visibleRows.has(row('mobile-host').id)}
      >
        {host.isLoading ? (
          <span className="text-xs text-[var(--text-3)]">Reading…</span>
        ) : host.data && host.data.urls.length > 0 ? (
          <div className="flex flex-col items-end gap-1">
            {host.data.urls.map((url) => (
              <span key={url} className="flex items-center gap-2">
                <code className="rounded bg-[var(--bg-3)] px-2 py-1 font-mono text-xs text-[var(--text-0)]">{url}</code>
                <button
                  type="button"
                  onClick={() => void copy(url, 'url')}
                  className="inline-flex h-6 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] hover:bg-[var(--bg-4)]"
                >
                  {copied === 'url' ? 'Copied' : 'Copy'}
                </button>
              </span>
            ))}
          </div>
        ) : (
          <span className="max-w-[320px] text-right text-xs text-[var(--text-3)]">
            {blocker ?? 'No LAN address was reported.'}
          </span>
        )}
      </SettingsRow>

      <SettingsRow
        id={row('mobile-pair').id}
        label={row('mobile-pair').label}
        description={row('mobile-pair').description}
        visible={visibleRows.has(row('mobile-pair').id)}
      >
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Input
            className="w-[180px] max-w-full"
            value={label}
            placeholder="Phone name"
            aria-label="Device name"
            onChange={(event) => setLabel(event.target.value)}
          />
          <button
            type="button"
            disabled={pair.isPending || blocker !== null}
            title={blocker ?? 'Mint a token for this device'}
            onClick={() => pair.mutate(label.trim() || 'Mobile device', { onSuccess: (data) => setPaired(data) })}
            className="inline-flex h-6 cursor-pointer items-center justify-center whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pair.isPending ? 'Pairing…' : 'Pair a device'}
          </button>
        </div>
      </SettingsRow>

      {devices.data && devices.data.length > 0 && (
        <div className="mt-3 rounded-lg border border-[var(--border-c)] bg-[var(--bg-2)] p-3">
          <p className="text-xs font-semibold text-[var(--text-0)]">Paired devices</p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {devices.data.map((device) => (
              <li key={device.id} className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-1)]">
                <span className="font-semibold">{device.name}</span>
                <code className="rounded bg-[var(--bg-3)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                  {device.prefix}…
                </code>
                <span className="text-[11px] text-[var(--text-3)]">
                  paired {relativeTime(device.createdAt)}
                  {device.lastUsedAt ? ` · last used ${relativeTime(device.lastUsedAt)}` : ' · never used'}
                </span>
                <button
                  type="button"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate(device.id)}
                  className="ml-auto inline-flex h-6 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-[11px] font-semibold text-[var(--text-0)] hover:bg-[var(--bg-4)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Revoke
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {blocker && (
        <p className="pt-1 text-xs leading-[1.6] text-[var(--accent)]" role="status">
          {blocker}
        </p>
      )}

      {pair.isError && (
        <p className="pt-1 text-xs leading-[1.6] text-[var(--red)]" role="alert">
          {pair.error instanceof Error ? pair.error.message : 'Pairing failed.'}
        </p>
      )}

      {paired && (
        <div className="mt-3 rounded-lg border border-[var(--border-c)] bg-[var(--bg-2)] p-3">
          <p className="flex items-center gap-2 text-xs font-semibold text-[var(--text-0)]">
            Device paired
            <SettingsChip tone="ok">shown once</SettingsChip>
          </p>
          <div className="mt-2 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded bg-[var(--bg-3)] px-2 py-1 font-mono text-xs text-[var(--text-0)]">
              {paired.token}
            </code>
            <button
              type="button"
              onClick={() => void copy(paired.token, 'token')}
              className="inline-flex h-6 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] hover:bg-[var(--bg-4)]"
            >
              {copied === 'token' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs leading-[1.6] text-[var(--text-2)]">
            {pairingChecklist(paired).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p className="mt-2 text-[11.5px] leading-[1.6] text-[var(--text-3)]">
            This token is not shown again. It is an ordinary personal API token, so it appears — and can be revoked — in
            Users → Sessions &amp; tokens. Clipboard access needs HTTPS, so on a plain-HTTP LAN link copy the field by
            hand. The packaged app (in progress) uses this address and token; until it ships, the PWA is the supported
            phone client.
          </p>
        </div>
      )}
    </SettingsSectionCard>
  );
}
