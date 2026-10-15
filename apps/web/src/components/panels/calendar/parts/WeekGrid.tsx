import { useMemo } from 'react';
import type { CalendarSource } from '@lofiaistudio/shared';
import { CALENDAR_DAY_END_MINUTES, CALENDAR_DAY_START_MINUTES } from '@lofiaistudio/shared';
import { useCalendarStore } from '@/stores/calendarStore';
import { cn } from '@/lib/utils';
import {
  WEEKDAY_LABELS,
  addDays,
  eventsForDay,
  formatDayLabel,
  formatMinutes,
  formatTimeRange,
  fromDateKey,
  hasConflict,
  layoutDayEvents,
  startOfWeek,
  toDateKey,
  todayKey,
} from '../calendarHelpers';
import { calendarColor } from '../calendarCatalog';
import type { CalendarEventView } from '../types';

/**
 * The Day/Week time grid: hour lines 07:00–21:00, one column per day, overlapping
 * events split into lanes, a now-line on today, and a conflict marker.
 *
 * The mock's constants (`HR = 56`, `S0 = 7`, `S1 = 21`) are preserved; the window
 * comes from the shared constants so the grid and the free-slot search cannot
 * disagree about the working day.
 */

const HOUR_HEIGHT = 56;
const DAY_START = CALENDAR_DAY_START_MINUTES;
const DAY_END = CALENDAR_DAY_END_MINUTES;
const HOURS = (DAY_END - DAY_START) / 60;
const SLOT_MINUTES = 15;

/** The day keys a view renders: one for Day, the cursor's week for Week. */
export function daysForView(view: 'day' | 'week', cursor: string): string[] {
  if (view === 'day') return [cursor];
  const sunday = startOfWeek(fromDateKey(cursor));
  return Array.from({ length: 7 }, (_, index) => toDateKey(addDays(sunday, index)));
}

export interface WeekGridProps {
  days: string[];
  views: CalendarEventView[];
  sources: CalendarSource[];
  onSelectEvent: (id: string) => void;
  /** An empty spot was clicked; open the modal for that day and time. */
  onCreateAt: (dateKey: string, startMinutes: number) => void;
}

export function WeekGrid({ days, views, sources, onSelectEvent, onCreateAt }: WeekGridProps) {
  const visibleCalendarIds = useCalendarStore((state) => state.visibleCalendarIds);
  const selectedEventId = useCalendarStore((state) => state.selectedEventId);
  const setCursor = useCalendarStore((state) => state.setCursor);
  const today = todayKey();
  const columns = `54px repeat(${days.length}, minmax(0, 1fr))`;

  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const showNow = nowMinutes > DAY_START && nowMinutes < DAY_END;

  const hourLabels = useMemo(() => Array.from({ length: HOURS }, (_, index) => DAY_START + index * 60), []);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid border-b border-[var(--border-c)] bg-[var(--bg-1)]" style={{ gridTemplateColumns: columns }}>
        <div />
        {days.map((day) => {
          const date = fromDateKey(day);
          const isToday = day === today;
          return (
            <button
              key={day}
              type="button"
              onClick={() => setCursor(day)}
              className="cursor-pointer py-2 text-center text-[12px] text-[var(--text-2)] transition-colors hover:bg-[var(--bg-2)]"
            >
              {WEEKDAY_LABELS[date.getDay()]}
              <b
                className={cn(
                  'mx-auto mt-0.5 block h-9 w-9 text-[20px] font-semibold leading-9 text-[var(--text-0)]',
                  isToday ? 'rounded-full bg-[var(--accent)] text-white' : 'rounded-full',
                )}
              >
                {date.getDate()}
              </b>
            </button>
          );
        })}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <div className="relative grid" style={{ gridTemplateColumns: columns, height: HOURS * HOUR_HEIGHT }}>
          <div className="relative">
            {hourLabels.map((minutes) => (
              <span
                key={minutes}
                className="absolute right-2 -translate-y-[7px] text-[11px] text-[var(--text-3)]"
                style={{ top: ((minutes - DAY_START) / 60) * HOUR_HEIGHT }}
              >
                {formatMinutes(minutes).replace(':00', '')}
              </span>
            ))}
          </div>

          {days.map((day) => {
            const dayEvents = eventsForDay(views, day, visibleCalendarIds);
            const laid = layoutDayEvents(dayEvents);
            return (
              <div
                key={day}
                className="relative border-l border-[var(--border-c)]"
                style={{
                  backgroundImage: 'linear-gradient(var(--border-c) 1px, transparent 1px)',
                  backgroundSize: `100% ${HOUR_HEIGHT}px`,
                }}
              >
                {/*
                  A real button sits behind the events: clicking empty space adds
                  an event (the mock's click-to-create) and the day stays reachable
                  by keyboard. Events paint above it, so they still receive their
                  own clicks.
                */}
                <button
                  type="button"
                  aria-label={`Add event on ${formatDayLabel(day)}`}
                  className="absolute inset-0 cursor-copy"
                  onClick={(clickEvent) => {
                    const rect = clickEvent.currentTarget.getBoundingClientRect();
                    const minutes =
                      Math.round((((clickEvent.clientY - rect.top) / HOUR_HEIGHT) * 60 + DAY_START) / SLOT_MINUTES) *
                      SLOT_MINUTES;
                    onCreateAt(day, Math.max(DAY_START, Math.min(minutes, DAY_END - 60)));
                  }}
                />
                {day === today && showNow && (
                  <div
                    className="pointer-events-none absolute left-0 right-0 z-[2] h-0.5 bg-[var(--red)]"
                    style={{ top: ((nowMinutes - DAY_START) / 60) * HOUR_HEIGHT }}
                  >
                    <span className="absolute -left-1 -top-1 h-2.5 w-2.5 rounded-full bg-[var(--red)]" />
                  </div>
                )}

                {laid.map(({ event, lane, laneCount }) => {
                  const color = calendarColor(sources, event.calendarId);
                  const conflict = hasConflict(event, dayEvents);
                  const width = 100 / laneCount;
                  return (
                    <button
                      key={event.id}
                      type="button"
                      onClick={() => onSelectEvent(event.id)}
                      className={cn(
                        'absolute cursor-pointer overflow-hidden rounded-lg border-l-[3px] px-[7px] py-[3px] text-left text-[12px] leading-[1.3] shadow-[0_1px_3px_rgba(0,0,0,0.13)] transition-[filter] hover:brightness-95',
                        selectedEventId === event.id && 'outline outline-2 outline-[var(--text-0)]',
                      )}
                      style={{
                        top: ((event.startMinutes - DAY_START) / 60) * HOUR_HEIGHT,
                        height: Math.max(20, ((event.endMinutes - event.startMinutes) / 60) * HOUR_HEIGHT - 2),
                        left: `calc(${lane * width}% + 2px)`,
                        width: `calc(${width}% - 5px)`,
                        background: `${color}22`,
                        borderColor: color,
                      }}
                    >
                      <b className="block truncate font-semibold text-[var(--text-0)]">{event.name}</b>
                      <span className="block truncate text-[var(--text-2)]">
                        {formatTimeRange(event.startMinutes, event.endMinutes)}
                      </span>
                      {conflict && (
                        <i
                          className="absolute right-1 top-0.5 font-extrabold not-italic text-[var(--red)]"
                          title="Overlaps another event"
                        >
                          !
                        </i>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
