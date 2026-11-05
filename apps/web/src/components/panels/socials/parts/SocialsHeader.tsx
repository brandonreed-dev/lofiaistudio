import { Plus, Send } from 'lucide-react';
import { ProjectScopeSelect } from '../../shared/ProjectScopeSelect';
import { btnPrimary, btnSecondary } from './shared/buttons';
import type { SocialsTab } from '../types';

/**
 * The panel header.
 *
 * Two actions, and which one leads depends on the tab: the Accounts tab is about connecting, the
 * Queue tab about writing. Both are always present so neither is a surprise.
 *
 * The mock's *Theme* belongs to the shell (`Layout`) and its *Sync feeds* belongs to the feed phase —
 * a sync with no sync service would be the "control that cannot act" the conventions forbid.
 */
export function SocialsHeader({
  onConnect,
  onCompose,
  busy,
  tab,
}: {
  onConnect: () => void;
  onCompose: () => void;
  busy: boolean;
  tab: SocialsTab;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-[22px] font-bold tracking-[-0.015em]">Socials</h1>
        <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
          Connect the networks you broadcast to, and queue what goes out. Credentials stay encrypted on this machine and
          are never read back.
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <ProjectScopeSelect id="socials-scope" />
        <button type="button" className={btnSecondary} onClick={onConnect} disabled={busy}>
          <Plus size={14} /> Connect account
        </button>
        <button
          type="button"
          className={tab === 'queue' ? btnPrimary : btnSecondary}
          onClick={onCompose}
          disabled={busy}
        >
          <Send size={14} /> Write a post
        </button>
      </div>
    </div>
  );
}
