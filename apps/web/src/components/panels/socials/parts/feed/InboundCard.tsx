import { RefreshCw } from 'lucide-react';
import { btnGhost, btnSecondary } from '../shared/buttons';
import { SOCIALS_FEED_NOTE, TONE_CLASS } from '../../socialsCatalog';
import type { InboundRow } from '../../types';

/**
 * One inbound item.
 *
 * Three things, and nothing else: **who** it is from and where it arrived, **what** they said, and the
 * two actions that are honest for a loopback build — reply (which composes a new post mentioning them)
 * and open on the platform, where the real thread lives.
 *
 * An unread row is marked by a dot *and* by the row's own weight rather than by colour alone, because
 * colour is the one cue a monochrome or high-contrast theme drops.
 */
export function InboundCard({
  row,
  busy,
  onReply,
  onToggleRead,
}: {
  row: InboundRow;
  busy: boolean;
  onReply: (row: InboundRow) => void;
  onToggleRead: (row: InboundRow) => void;
}) {
  const { item } = row;

  return (
    <article
      className="rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] p-4"
      aria-label={`${row.kindLabel} from ${item.author}`}
    >
      <header className="mb-2 flex flex-wrap items-center gap-2">
        {!item.read && (
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]"
            data-testid="social-feed-unread-dot"
            aria-hidden="true"
          />
        )}
        <span className={`text-[11px] font-semibold uppercase tracking-wide ${TONE_CLASS[row.kindTone].text}`}>
          {row.kindLabel}
        </span>
        <span className="text-[12.5px] font-semibold text-[var(--text-0)]">{item.author}</span>
        {item.authorHandle && item.authorHandle !== item.author && (
          <span className="text-[11.5px] text-[var(--text-3)]">@{item.authorHandle}</span>
        )}
        <span className="text-[11.5px] text-[var(--text-3)]">· {row.accountLabel}</span>
        {/* Answered is a state of the *item*, so it is shown beside its kind rather than in the actions. */}
        {item.repliedAt && (
          <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--green)]">
            Replied
          </span>
        )}
        <span className="ml-auto text-[11.5px] text-[var(--text-3)]" title={item.receivedAt}>
          {row.age}
        </span>
      </header>

      <p
        className={`whitespace-pre-wrap text-[13px] leading-relaxed ${item.read ? 'text-[var(--text-2)]' : 'text-[var(--text-0)]'}`}
      >
        {item.body}
      </p>

      <footer className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className={btnGhost} onClick={() => onReply(row)} disabled={busy}>
          Reply
        </button>
        <button type="button" className={btnGhost} onClick={() => onToggleRead(row)}>
          {item.read ? 'Mark unread' : 'Mark read'}
        </button>
        {item.externalUrl && (
          <a
            className={btnGhost}
            href={item.externalUrl}
            target="_blank"
            rel="noreferrer noopener"
            // The platform's own page is where the thread is; we only hold a copy of one message.
          >
            Open on {row.platformLabel}
          </a>
        )}
      </footer>
    </article>
  );
}

/** The feed's own Sync control, drawn beside the tab's heading. */
export function FeedSyncButton({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <button type="button" className={btnSecondary} onClick={onClick} disabled={busy}>
      <RefreshCw size={13} className={busy ? 'animate-spin' : undefined} aria-hidden="true" />
      {busy ? 'Syncing…' : 'Sync now'}
    </button>
  );
}

/**
 * The sentence that keeps the feed honest.
 *
 * Both halves are limitations a reader would otherwise discover as a bug: a reply here is not threaded,
 * and new items are pulled on a timer rather than pushed.
 */
export function SocialsFeedNote() {
  return <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-3)]">{SOCIALS_FEED_NOTE}</p>;
}
