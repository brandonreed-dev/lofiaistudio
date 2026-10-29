import { SubTab } from '@/components/ui';
import type { SocialsTab } from '../types';

/**
 * The panel's tab strip.
 *
 * Three entries with **live counts** — the accounts that exist, the posts the queue holds, and the
 * feed's total · unread — plus Analytics, which has no single number to show. Built on `SubTab` inside
 * a `role="group"` rather than a `tablist`, because `SubTab` carries no `role="tab"` and a tablist whose
 * children are not tabs is an axe `aria-required-children` failure — the Users and Servers passes both
 * record that.
 */
export function SocialsTabs({
  tab,
  onTab,
  accountCount,
  queueCount,
  feedCount,
  unreadCount,
}: {
  tab: SocialsTab;
  onTab: (tab: SocialsTab) => void;
  accountCount: number;
  queueCount: number;
  feedCount: number;
  /** Shown as `12 · 3` on the feed tab, so the unread count is beside the total it belongs to. */
  unreadCount: number;
}) {
  return (
    <div
      role="group"
      aria-label="Socials view"
      className="mb-4 flex items-center gap-1 border-b border-[var(--border-c)]"
    >
      <SubTab active={tab === 'accounts'} onClick={() => onTab('accounts')}>
        Accounts
        <span className="ml-1.5 text-[11px] text-[var(--text-3)]">{accountCount}</span>
      </SubTab>
      <SubTab active={tab === 'queue'} onClick={() => onTab('queue')}>
        Queue
        <span className="ml-1.5 text-[11px] text-[var(--text-3)]">{queueCount}</span>
      </SubTab>
      <SubTab active={tab === 'feed'} onClick={() => onTab('feed')}>
        Feed
        <span className="ml-1.5 text-[11px] text-[var(--text-3)]">
          {feedCount}
          {/* The unread count is the number that decides whether to look, so it is not a subtle dot. */}
          {unreadCount > 0 && <span className="ml-1 font-semibold text-[var(--accent)]">· {unreadCount}</span>}
        </span>
      </SubTab>
      {/* No count on Analytics: a number beside a tab is a claim about what is inside it, and this tab
          has three unrelated figures rather than one. */}
      <SubTab active={tab === 'analytics'} onClick={() => onTab('analytics')}>
        Analytics
      </SubTab>
    </div>
  );
}
