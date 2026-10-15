import { Plus, RefreshCw } from 'lucide-react';
import type { CalendarSource } from '@lofiaistudio/shared';
import { useCalendarStore } from '@/stores/calendarStore';

/**
 * The rail's calendar list.
 *
 * Every calendar is ticked independently; the two built-ins start on and any
 * email-account calendar starts off (it is not synced — see `calendarCatalog`).
 * The note and the buttons beneath are the honest path to more calendars: sync
 * what is connected, or connect an account in Inbox.
 */
export function CalendarList({
  sources,
  onAddAccount,
  onSync,
  syncing,
}: {
  sources: CalendarSource[];
  onAddAccount: () => void;
  /** Push/pull every connected calendar. */
  onSync: () => void;
  syncing: boolean;
}) {
  const visibleCalendarIds = useCalendarStore((state) => state.visibleCalendarIds);
  const toggleCalendar = useCalendarStore((state) => state.toggleCalendar);

  return (
    <div>
      <div className="flex flex-col gap-1">
        {sources.map((source) => (
          <div key={source.id} className="flex items-center gap-2.5 px-0.5 py-[5px]">
            <input
              id={`calendar-${source.id}`}
              type="checkbox"
              className="accent-[var(--accent)]"
              checked={visibleCalendarIds.includes(source.id)}
              onChange={() => toggleCalendar(source.id)}
            />
            <span
              className="h-[11px] w-[11px] shrink-0 rounded-[3px]"
              style={{ background: source.color }}
              aria-hidden
            />
            <label htmlFor={`calendar-${source.id}`} className="min-w-0 cursor-pointer">
              <span className="block truncate text-[13px] text-[var(--text-0)]">{source.name}</span>
              <span className="block text-[12px] text-[var(--text-2)]">{source.subtitle}</span>
            </label>
          </div>
        ))}
      </div>

      <p className="mt-1.5 text-[12px] text-[var(--text-2)]">
        Synced through the email accounts you connected in Inbox.
      </p>
      <div className="mt-2 flex gap-1.5">
        <button
          type="button"
          className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-1.5 text-[13px] font-medium text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] disabled:cursor-not-allowed disabled:opacity-60"
          onClick={onSync}
          disabled={syncing}
        >
          <RefreshCw size={13} className={syncing ? 'animate-spin' : undefined} />
          {syncing ? 'Syncing…' : 'Sync'}
        </button>
        <button
          type="button"
          className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-1.5 text-[13px] font-medium text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={onAddAccount}
        >
          <Plus size={13} /> Add account
        </button>
      </div>
    </div>
  );
}
