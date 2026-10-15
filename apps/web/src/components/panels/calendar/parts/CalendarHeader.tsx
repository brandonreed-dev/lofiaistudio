import type { RefObject } from 'react';
import { ChevronLeft, ChevronRight, Plus, Sparkles } from 'lucide-react';
import { useModelStore } from '@/stores/modelStore';
import { useCalendarStore } from '@/stores/calendarStore';
import { cn } from '@/lib/utils';
import {
  addDays,
  formatDayLabel,
  formatMonthLabel,
  formatWeekLabel,
  fromDateKey,
  startOfWeek,
  toDateKey,
} from '../calendarHelpers';
import type { CalendarView } from '../types';

/**
 * The Calendar top bar: Today, ‹ ›, the view title, the Day/Week/Month/Agenda
 * segmented control, the natural-language quick-add box, the on-device model pill
 * and the New-event button.
 *
 * It reads the store directly (the title and the ‹ › steps are pure functions of
 * the view and the focused date), so the panel root does not have to thread them
 * through.
 */

const VIEWS: { key: CalendarView; label: string }[] = [
  { key: 'day', label: 'Day' },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
  { key: 'agenda', label: 'Agenda' },
];

export interface CalendarHeaderProps {
  /** The quick-add input, so the `/` hotkey can focus it. */
  inputRef: RefObject<HTMLInputElement>;
  /** Enter in the quick-add box. */
  onQuickAdd: (text: string) => void;
  onNewEvent: () => void;
}

export function CalendarHeader({ inputRef, onQuickAdd, onNewEvent }: CalendarHeaderProps) {
  const view = useCalendarStore((state) => state.view);
  const cursor = useCalendarStore((state) => state.cursor);
  const setView = useCalendarStore((state) => state.setView);
  const setCursor = useCalendarStore((state) => state.setCursor);
  const model = useModelStore((state) => state.selectedModel.text);
  const provider = useModelStore((state) => state.selectedProvider.text);

  const weekStart = startOfWeek(fromDateKey(cursor));
  const title =
    view === 'month'
      ? formatMonthLabel(cursor)
      : view === 'agenda'
        ? 'Upcoming'
        : view === 'day'
          ? formatDayLabel(cursor)
          : formatWeekLabel(toDateKey(weekStart), toDateKey(addDays(weekStart, 6)));

  const step = (direction: number) => {
    if (view === 'month') {
      const date = fromDateKey(cursor);
      setCursor(toDateKey(new Date(date.getFullYear(), date.getMonth() + direction, 1)));
      return;
    }
    setCursor(toDateKey(addDays(fromDateKey(cursor), direction * (view === 'day' ? 1 : 7))));
  };

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2.5">
      <button
        type="button"
        className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-[13px] font-medium text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
        onClick={() => setCursor(toDateKey(new Date()))}
      >
        Today
      </button>
      <button
        type="button"
        aria-label="Previous"
        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
        onClick={() => step(-1)}
      >
        <ChevronLeft size={16} />
      </button>
      <button
        type="button"
        aria-label="Next"
        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
        onClick={() => step(1)}
      >
        <ChevronRight size={16} />
      </button>

      <h1 className="min-w-[170px] text-[19px] font-bold tracking-[-0.015em]" aria-live="polite">
        {title}
      </h1>

      <div className="flex rounded-[10px] bg-[var(--bg-2)] p-[3px]" role="group" aria-label="Calendar view">
        {VIEWS.map((option) => (
          <button
            key={option.key}
            type="button"
            aria-pressed={view === option.key}
            onClick={() => setView(option.key)}
            className={cn(
              'cursor-pointer rounded-lg px-3 py-1 text-[13px] font-medium transition-colors',
              view === option.key
                ? 'bg-[var(--bg-1)] text-[var(--text-0)] shadow-[0_1px_3px_rgba(0,0,0,0.13)]'
                : 'text-[var(--text-2)] hover:text-[var(--text-0)]',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      <span className="flex-1" />

      <label className="flex w-[360px] max-w-full items-center gap-2 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-1.5 focus-within:border-[var(--accent)]">
        <Sparkles size={14} className="shrink-0 text-[var(--text-3)]" />
        <input
          ref={inputRef}
          aria-label="Add or ask"
          className="w-full bg-transparent text-[13px] text-[var(--text-0)] outline-none placeholder:text-[var(--text-3)]"
          placeholder="Add or ask: “Focus block tomorrow 2-4pm”"
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            const value = event.currentTarget.value.trim();
            if (!value) return;
            onQuickAdd(value);
            event.currentTarget.value = '';
          }}
        />
        <kbd className="rounded border border-[var(--border-c)] px-1.5 font-mono text-[11px] text-[var(--text-3)]">
          /
        </kbd>
      </label>

      <span
        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-bg)] px-2.5 py-1 text-[12px] font-semibold text-[var(--accent)]"
        title="Events are summarised and briefed locally"
      >
        <span className="h-[7px] w-[7px] rounded-full bg-[var(--green)]" />
        {/* The real selected model, or an honest on-device label — never a model
            the server has not confirmed (see the Inbox deviation). */}
        {model ? `${model} · ${provider ?? 'local'}` : 'on-device · local'}
      </span>

      <button
        type="button"
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff]"
        onClick={onNewEvent}
      >
        <Plus size={14} /> New event
      </button>
    </div>
  );
}
