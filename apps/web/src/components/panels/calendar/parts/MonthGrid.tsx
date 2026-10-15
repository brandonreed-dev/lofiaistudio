import type { CalendarSource } from '@lofiaistudio/shared';
import { useCalendarStore } from '@/stores/calendarStore';
import { cn } from '@/lib/utils';
import {
  WEEKDAY_LABELS,
  eventsForDay,
  formatDayLabel,
  formatMinutes,
  fromDateKey,
  monthGrid,
  todayKey,
} from '../calendarHelpers';
import { calendarColor } from '../calendarCatalog';
import type { CalendarEventView } from '../types';

/**
 * The Month grid: 6 weeks of cells, up to three event chips per day plus a
 * "+N more" line that opens that day in the Day view.
 *
 * The month is for overview and navigation: the date is a real button that
 * focuses the day, chips select an event, and "+N more" opens the day. Creating
 * an event happens in Day/Week (or from "New event", which uses the focused
 * date) — the mock's click-anywhere-in-a-cell-to-create is not carried over
 * because it cannot be expressed without nesting interactive elements.
 */
export function MonthGrid({
  views,
  sources,
  onSelectEvent,
  onOpenDay,
}: {
  views: CalendarEventView[];
  sources: CalendarSource[];
  onSelectEvent: (id: string) => void;
  onOpenDay: (dateKey: string) => void;
}) {
  const cursor = useCalendarStore((state) => state.cursor);
  const visibleCalendarIds = useCalendarStore((state) => state.visibleCalendarIds);
  const selectedEventId = useCalendarStore((state) => state.selectedEventId);
  const setCursor = useCalendarStore((state) => state.setCursor);
  const today = todayKey();
  const month = fromDateKey(cursor).getMonth();
  const cells = monthGrid(cursor);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid grid-cols-7 border-b border-[var(--border-c)] bg-[var(--bg-1)]">
        {WEEKDAY_LABELS.map((label) => (
          <div key={label} className="py-2 text-center text-[12px] text-[var(--text-2)]">
            {label}
          </div>
        ))}
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6">
        {cells.map((day) => {
          const dayEvents = eventsForDay(views, day, visibleCalendarIds);
          const date = fromDateKey(day);
          const outside = date.getMonth() !== month;
          return (
            <div
              key={day}
              className={cn(
                'overflow-hidden border-b border-r border-[var(--border-c)] bg-[var(--bg-1)] px-1.5 py-1',
                outside && 'bg-[var(--bg-0)]',
              )}
            >
              <button
                type="button"
                aria-label={`Focus ${formatDayLabel(day)}`}
                aria-current={day === cursor ? 'date' : undefined}
                onClick={() => setCursor(day)}
                className={cn(
                  'inline-grid h-6 w-6 cursor-pointer place-items-center rounded-full text-[12px] transition-colors hover:bg-[var(--bg-3)]',
                  day === today ? 'bg-[var(--accent)] font-bold text-white' : 'text-[var(--text-1)]',
                )}
              >
                {date.getDate()}
              </button>

              {dayEvents.slice(0, 3).map((event) => {
                const color = calendarColor(sources, event.calendarId);
                return (
                  <button
                    key={event.id}
                    type="button"
                    onClick={() => onSelectEvent(event.id)}
                    title={`${event.name} · ${formatMinutes(event.startMinutes)}`}
                    className={cn(
                      'mt-0.5 block w-full cursor-pointer truncate rounded-[5px] border-l-[3px] px-1.5 py-px text-left text-[11.5px] text-[var(--text-0)]',
                      selectedEventId === event.id && 'outline outline-2 outline-[var(--text-0)]',
                    )}
                    style={{ background: `${color}22`, borderColor: color }}
                  >
                    {event.name}
                  </button>
                );
              })}

              {dayEvents.length > 3 && (
                <button
                  type="button"
                  onClick={() => onOpenDay(day)}
                  className="mt-0.5 cursor-pointer text-[12px] text-[var(--text-2)] hover:text-[var(--accent)]"
                >
                  +{dayEvents.length - 3} more
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
