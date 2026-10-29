import { MoreHorizontal } from 'lucide-react';
import { relativeTime } from '@/components/ui';
import { Switch } from '@/components/ui/switch';
import type { SocialAccount } from '@lofiaistudio/shared';
import { btnSecondary, card } from '../shared/buttons';
import { SocialPlatformTile, SocialStatusBadge } from '../shared/SocialBadges';
import type { AccountRow } from '../../types';

/**
 * One connected account.
 *
 * **The name is the only thing that opens the editor.** The card itself is not a click
 * target and holds no nested controls, so the switch and *Manage* are reachable by
 * keyboard and by a pointer independently — the Models/Tasks rule, which exists because a
 * clickable row containing buttons makes every button click also trigger the row.
 *
 * The switch writes `enabled` (a stored field), which is why it is a real control rather
 * than a label: `createCloudAdapters` and the sync pass both read that flag.
 */
export function AccountCard({
  row,
  busy,
  onOpen,
  onToggle,
}: {
  row: AccountRow;
  busy: boolean;
  onOpen: (accountId: string) => void;
  onToggle: (account: SocialAccount, enabled: boolean) => void;
}) {
  const { account } = row;

  return (
    <div className={`${card} flex flex-col gap-3 p-4`}>
      <div className="flex items-start gap-3">
        <SocialPlatformTile label={row.platformLabel} colour={row.colour} />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onOpen(account.id)}
            className="block max-w-full cursor-pointer truncate text-left text-[14.5px] font-semibold text-[var(--text-0)] hover:underline"
          >
            {account.name}
          </button>
          <div className="truncate font-mono text-[11.5px] text-[var(--text-3)]">{account.handle}</div>
        </div>
        <SocialStatusBadge label={row.statusLabel} tone={row.statusTone} />
      </div>

      <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--bg-2)] px-3 py-2">
        <div>
          <div className="text-[11px] text-[var(--text-3)]">Audience</div>
          <div className="text-[14px] font-semibold">{row.audience}</div>
        </div>
        <div>
          <div className="text-[11px] text-[var(--text-3)]">Last sync</div>
          <div className="text-[14px] font-semibold">
            {account.lastSyncAt ? relativeTime(account.lastSyncAt) : 'Never'}
          </div>
        </div>
      </div>

      <p className="line-clamp-2 min-h-[2.2em] text-[11.5px] text-[var(--text-3)]" title={row.detail}>
        {row.detail}
      </p>

      <div className="mt-auto flex items-center gap-2">
        <Switch
          checked={account.enabled}
          onChange={(checked) => onToggle(account, checked)}
          label={`Enable ${account.name}`}
          disabled={busy}
        />
        <span className="text-[11.5px] text-[var(--text-3)]">{account.enabled ? 'Enabled' : 'Paused'}</span>
        <span className="flex-1" />
        <button type="button" className={btnSecondary} onClick={() => onOpen(account.id)} disabled={busy}>
          <MoreHorizontal size={14} /> Manage
        </button>
      </div>
    </div>
  );
}
