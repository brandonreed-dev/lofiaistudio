import { Mail } from 'lucide-react';
import type { CalendarSource } from '@lofiaistudio/shared';
import { formatDayLabel, formatTimeRange, groupAgenda, todayKey } from '../calendarHelpers';
import { calendarColor } from '../calendarCatalog';
import type { CalendarEventView } from '../types';

/**
 * The Agenda view: every upcoming event from today, grouped by day.
 *
 * It lists from *today* rather than the focused date (as the mock does), because
 * "Upcoming" that starts in the past is not upcoming.
 */
export function AgendaList({
  views,
  sources,
  onSelectEvent,
}: {
  views: CalendarEventView[];
  sources: CalendarSource[];
  onSelectEvent: (id: string) => void;
}) {
  const today = todayKey();
  const groups = groupAgenda(views, today);

  if (!groups.length) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-center text-[13px] text-[var(--text-2)]">
        Nothing upcoming. Press{' '}
        <kbd className="mx-1 rounded border border-[var(--border-c)] px-1.5 font-mono text-[11px]">n</kbd> to add an
        event.
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto p-5">
      {groups.map((group) => (
        <div key={group.date}>
          <div className="mb-1.5 mt-3.5 text-[13.5px] font-bold text-[var(--text-0)]">
            {group.date === today ? 'Today · ' : ''}
            {formatDayLabel(group.date)}
          </div>
          <div className="flex flex-col gap-1.5">
            {group.events.map((event) => {
              const color = calendarColor(sources, event.calendarId);
              return (
                <button
                  key={event.id}
                  type="button"
                  onClick={() => onSelectEvent(event.id)}
                  className="flex cursor-pointer items-center gap-3 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-2 text-left transition-colors hover:border-[var(--accent)]"
                >
                  <span className="h-[30px] w-1 shrink-0 rounded-sm" style={{ background: color }} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-[13.5px] font-semibold text-[var(--text-0)]">{event.name}</b>
                    <span className="block text-[12px] text-[var(--text-2)]">
                      {formatTimeRange(event.startMinutes, event.endMinutes)}
                      {event.linkedMessageSubject ? ' · linked email' : ''}
                      {event.readOnly ? ' · scheduled run' : ''}
                    </span>
                  </span>
                  {event.linkedMessageSubject && <Mail size={13} className="shrink-0 text-[var(--text-3)]" />}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
