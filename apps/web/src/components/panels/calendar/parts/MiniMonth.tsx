import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useCalendarStore } from '@/stores/calendarStore';
import { cn } from '@/lib/utils';
import {
  WEEKDAY_INITIALS,
  formatMonthLabel,
  fromDateKey,
  monthGrid,
  startOfWeek,
  toDateKey,
  todayKey,
} from '../calendarHelpers';

/**
 * The rail's mini month. Clicking a day focuses it in the main view (and steps
 * the month), which is the mock's behaviour.
 *
 * It owns no state: the focused date is the store's `cursor`, shared with the
 * header and every view.
 */
export function MiniMonth() {
  const cursor = useCalendarStore((state) => state.cursor);
  const setCursor = useCalendarStore((state) => state.setCursor);

  const cells = monthGrid(cursor);
  const month = fromDateKey(cursor).getMonth();
  const today = todayKey();
  const weekStart = toDateKey(startOfWeek(fromDateKey(cursor)));

  const stepMonth = (direction: number) => {
    const date = fromDateKey(cursor);
    setCursor(toDateKey(new Date(date.getFullYear(), date.getMonth() + direction, 1)));
  };

  return (
    <div>
      <div className="flex items-center gap-1">
        <b className="text-[13px] font-semibold">{formatMonthLabel(cursor)}</b>
        <span className="flex-1" />
        <button
          type="button"
          aria-label="Previous month"
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          onClick={() => stepMonth(-1)}
        >
          <ChevronLeft size={13} />
        </button>
        <button
          type="button"
          aria-label="Next month"
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          onClick={() => stepMonth(1)}
        >
          <ChevronRight size={13} />
        </button>
      </div>

      <div className="mt-2 grid grid-cols-7 gap-[2px] text-center text-[12px]">
        {WEEKDAY_INITIALS.map((initial, index) => (
          <b key={`${initial}-${index}`} className="py-[3px] text-[11px] font-semibold text-[var(--text-3)]">
            {initial}
          </b>
        ))}
        {cells.map((key) => {
          const date = fromDateKey(key);
          const isToday = key === today;
          const isCursor = key === cursor;
          const inWeek = toDateKey(startOfWeek(date)) === weekStart;
          return (
            <button
              key={key}
              type="button"
              aria-label={key}
              aria-current={isCursor ? 'date' : undefined}
              onClick={() => setCursor(key)}
              className={cn(
                'aspect-square cursor-pointer rounded-full p-0 text-[12px] transition-colors',
                date.getMonth() !== month && 'text-[var(--text-3)] opacity-50',
                !isToday && !isCursor && inWeek && 'bg-[var(--accent-bg)]',
                isToday && 'bg-[var(--accent)] font-bold text-white',
                isCursor && !isToday && 'ring-1 ring-[var(--accent)]',
                !isToday && !inWeek && 'hover:bg-[var(--bg-3)]',
              )}
            >
              {date.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}
