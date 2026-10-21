import type {
  CalendarEvent,
  EmailAISummary,
  EmailClassification,
  InboxMessage,
  TaskSchedule,
} from '@lofiaistudio/shared';
import {
  CALENDAR_FREE_SLOT_END_MINUTES,
  CALENDAR_FREE_SLOT_START_MINUTES,
  CALENDAR_SLOT_STEP_MINUTES,
} from '@lofiaistudio/shared';
import { AGENTS_CALENDAR_ID, LOCAL_CALENDAR_ID } from './calendarCatalog';
import type { AgendaGroup, CalendarEventView, EventDraft, InboxSuggestion, LaidOutEvent } from './types';

/**
 * Pure calendar logic — dates, layout, conflicts, free slots, quick-add parsing
 * and the two derived overlays. No React, no store, no DOM: everything here is a
 * plain function so it can be unit-tested directly (`calendarHelpers.test.ts`).
 *
 * The panel's components only wire state into these.
 */

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const WEEKDAY_INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
export const MONTH_LABELS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

// ── Dates ─────────────────────────────────────────────────────────────────────

/** A `Date` as a local `YYYY-MM-DD` key. */
export function toDateKey(date: Date): string {
  const month = `0${date.getMonth() + 1}`.slice(-2);
  const day = `0${date.getDate()}`.slice(-2);
  return `${date.getFullYear()}-${month}-${day}`;
}

/** A `YYYY-MM-DD` key as local midnight. */
export function fromDateKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

/** Today as a local `YYYY-MM-DD` key. */
export function todayKey(): string {
  return toDateKey(new Date());
}

/** `date` shifted by `days`, preserving the time of day. */
export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

/** The Sunday that starts `date`'s week (the grid is Sunday-first, as in the mock). */
export function startOfWeek(date: Date): Date {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return addDays(day, -day.getDay());
}

/** `date` at local midnight. */
export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

// ── Formatting ────────────────────────────────────────────────────────────────

/** Minutes from midnight as `9 AM`, `9:30 AM`, `12 PM` (the mock's `tf`). */
export function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const suffix = hours < 12 ? ' AM' : ' PM';
  return `${hours % 12 || 12}${mins ? `:${`0${mins}`.slice(-2)}` : ''}${suffix}`;
}

/** `9 AM – 9:30 AM`. */
export function formatTimeRange(startMinutes: number, endMinutes: number): string {
  return `${formatMinutes(startMinutes)} – ${formatMinutes(endMinutes)}`;
}

/** `Thu, Oct 15`. */
export function formatDayLabel(key: string): string {
  const date = fromDateKey(key);
  return `${WEEKDAY_LABELS[date.getDay()]}, ${MONTH_LABELS[date.getMonth()]!.slice(0, 3)} ${date.getDate()}`;
}

/** `October 2026`. */
export function formatMonthLabel(key: string): string {
  const date = fromDateKey(key);
  return `${MONTH_LABELS[date.getMonth()]} ${date.getFullYear()}`;
}

/** `October 12–18, 2026`, or `Oct 26 – Nov 1, 2026` across a month boundary. */
export function formatWeekLabel(startKey: string, endKey: string): string {
  const start = fromDateKey(startKey);
  const end = fromDateKey(endKey);
  if (start.getMonth() === end.getMonth()) {
    return `${MONTH_LABELS[start.getMonth()]} ${start.getDate()}–${end.getDate()}, ${end.getFullYear()}`;
  }
  return `${MONTH_LABELS[start.getMonth()]!.slice(0, 3)} ${start.getDate()} – ${MONTH_LABELS[end.getMonth()]!.slice(
    0,
    3,
  )} ${end.getDate()}, ${end.getFullYear()}`;
}

// ── Views ─────────────────────────────────────────────────────────────────────

/** The 42 day-keys (6 weeks, Sunday-first) of the month containing `cursorKey`. */
export function monthGrid(cursorKey: string): string[] {
  const cursor = fromDateKey(cursorKey);
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const gridStart = startOfWeek(first);
  return Array.from({ length: 42 }, (_, index) => toDateKey(addDays(gridStart, index)));
}

/** A stored event as the views render it. */
export function toEventView(event: CalendarEvent): CalendarEventView {
  return {
    id: event.id,
    name: event.name,
    date: event.date,
    startMinutes: event.startMinutes,
    endMinutes: event.endMinutes,
    calendarId: event.calendarId,
    ...(event.notes !== undefined ? { notes: event.notes } : {}),
    ...(event.linkedMessageId !== undefined ? { linkedMessageId: event.linkedMessageId } : {}),
    ...(event.linkedMessageSubject !== undefined ? { linkedMessageSubject: event.linkedMessageSubject } : {}),
    readOnly: false,
    origin: 'stored',
  };
}

/**
 * A scheduled task's next run as a read-only calendar entry.
 *
 * Only enabled tasks with a computed `nextRunAt` produce one — a disabled task
 * has no next run, and inventing one would put a run on the grid that will never
 * happen. Assumes a 15-minute run, which is what the mock draws.
 */
export function eventFromTask(task: TaskSchedule): CalendarEventView | null {
  if (!task.enabled || !task.nextRunAt) return null;
  const at = new Date(task.nextRunAt);
  if (Number.isNaN(at.getTime())) return null;
  const startMinutes = at.getHours() * 60 + at.getMinutes();
  return {
    id: `task:${task.id}`,
    name: task.name,
    date: toDateKey(at),
    startMinutes,
    endMinutes: Math.min(startMinutes + 15, 24 * 60),
    calendarId: AGENTS_CALENDAR_ID,
    readOnly: true,
    origin: 'task',
  };
}

/**
 * Stored events plus the read-only scheduled-run overlay — the list every view
 * renders.
 *
 * The panel and the sidebar's Calendar badge both build it here, so "what is on
 * the calendar" is one rule rather than two implementations that could drift.
 */
export function calendarViews(events: CalendarEvent[], tasks: TaskSchedule[]): CalendarEventView[] {
  const stored = events.map(toEventView);
  const agentEvents = tasks.map(eventFromTask).filter((event): event is CalendarEventView => event !== null);
  return [...stored, ...agentEvents];
}

/** The events on one day whose calendar is ticked on, earliest first. */
export function eventsForDay(
  views: CalendarEventView[],
  dateKey: string,
  visibleCalendarIds: string[],
): CalendarEventView[] {
  const visible = new Set(visibleCalendarIds);
  return views
    .filter((event) => event.date === dateKey && visible.has(event.calendarId))
    .sort((a, b) => a.startMinutes - b.startMinutes);
}

// ── Layout ────────────────────────────────────────────────────────────────────

/**
 * Assigns each event a lane within its overlapping cluster (the mock's lane
 * algorithm). Events that do not overlap share lane 0 and the full width; a
 * transitively overlapping group splits the column into `laneCount` lanes.
 */
export function layoutDayEvents(events: CalendarEventView[]): LaidOutEvent[] {
  const sorted = [...events].sort((a, b) => a.startMinutes - b.startMinutes);
  const out: LaidOutEvent[] = [];
  let cluster: CalendarEventView[] = [];
  let clusterEnd = 0;

  const flush = (): void => {
    if (!cluster.length) return;
    const laneEnds: number[] = [];
    const assigned: Array<{ event: CalendarEventView; lane: number }> = [];
    for (const event of cluster) {
      let lane = 0;
      while (laneEnds[lane] !== undefined && laneEnds[lane]! > event.startMinutes) lane += 1;
      laneEnds[lane] = event.endMinutes;
      assigned.push({ event, lane });
    }
    for (const { event, lane } of assigned) out.push({ event, lane, laneCount: laneEnds.length });
    cluster = [];
    clusterEnd = 0;
  };

  for (const event of sorted) {
    if (cluster.length && event.startMinutes >= clusterEnd) flush();
    cluster.push(event);
    clusterEnd = Math.max(clusterEnd, event.endMinutes);
  }
  flush();

  return out;
}

/** True when `event` overlaps any other event in `dayEvents`. */
export function hasConflict(event: CalendarEventView, dayEvents: CalendarEventView[]): boolean {
  return dayEvents.some(
    (other) => other.id !== event.id && other.startMinutes < event.endMinutes && other.endMinutes > event.startMinutes,
  );
}

/**
 * The first `durationMinutes` slot in the day that no event overlaps, searching
 * the working window in `step` increments (09:00–18:00 by 15 minutes by default).
 * `null` when the window is full.
 */
export function findFreeSlot(
  dayEvents: CalendarEventView[],
  durationMinutes: number,
  options: { start?: number; end?: number; step?: number } = {},
): number | null {
  const start = options.start ?? CALENDAR_FREE_SLOT_START_MINUTES;
  const end = options.end ?? CALENDAR_FREE_SLOT_END_MINUTES;
  const step = options.step ?? CALENDAR_SLOT_STEP_MINUTES;
  const duration = Math.max(step, durationMinutes);

  for (let minute = start; minute + duration <= end; minute += step) {
    const overlaps = dayEvents.some((event) => event.startMinutes < minute + duration && event.endMinutes > minute);
    if (!overlaps) return minute;
  }
  return null;
}

// ── Quick add ─────────────────────────────────────────────────────────────────

/** A blank draft for the modal, defaulting to a 9–10 AM slot. */
export function defaultEventDraft(
  dateKey: string,
  startMinutes = 9 * 60,
  calendarId: string = LOCAL_CALENDAR_ID,
): EventDraft {
  return {
    name: '',
    date: dateKey,
    startMinutes,
    endMinutes: Math.min(startMinutes + 60, 24 * 60),
    calendarId,
  };
}

/**
 * Parses the quick-add box ("Focus block tomorrow 2-4pm") into a draft the modal
 * can open with. Ports the mock's parser: an optional day word and one time
 * range or single time; whatever is left becomes the title.
 */
export function parseQuickAdd(text: string, today: Date): EventDraft {
  const low = text.toLowerCase();
  let date = startOfDay(today);

  if (/tomorrow/.test(low)) {
    date = addDays(date, 1);
  } else {
    for (let index = 0; index < WEEKDAY_LABELS.length; index += 1) {
      const label = WEEKDAY_LABELS[index]!.toLowerCase();
      if (new RegExp(`\\b${label}\\w*`).test(low)) {
        const offset = (index - today.getDay() + 7) % 7;
        date = addDays(startOfDay(today), offset || 7);
      }
    }
  }

  const range = low.match(/(\d{1,2})(?::(\d\d))?\s*(?:-|to)\s*(\d{1,2})(?::(\d\d))?\s*(am|pm)?/);
  const single = low.match(/(\d{1,2})(?::(\d\d))?\s*(am|pm)/);
  let startMinutes = 10 * 60;
  let endMinutes: number | null = null;

  if (range) {
    const meridiem = range[5] ?? 'pm';
    let first = Number(range[1]);
    let second = Number(range[3]);
    if (meridiem === 'pm' && second < 12) second += 12;
    if (first <= second - 12 || (meridiem === 'pm' && first < 12 && first + 12 <= second)) first += 12;
    startMinutes = first * 60 + (Number(range[2]) || 0);
    endMinutes = second * 60 + (Number(range[4]) || 0);
  } else if (single) {
    let hours = Number(single[1]);
    if (single[3] === 'pm' && hours < 12) hours += 12;
    if (single[3] === 'am' && hours === 12) hours = 0;
    startMinutes = hours * 60 + (Number(single[2]) || 0);
  }

  if (endMinutes === null || endMinutes <= startMinutes) endMinutes = startMinutes + 60;

  const name = text
    .replace(/\b(tomorrow|today|mon|tue|wed|thu|fri|sat|sun)\w*/gi, '')
    .replace(/\d{1,2}(:\d\d)?\s*(-|to)\s*\d{1,2}(:\d\d)?\s*(am|pm)?/i, '')
    .replace(/\d{1,2}(:\d\d)?\s*(am|pm)/i, '')
    .replace(/\b(at|on|for)\b\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    name: name ? name[0]!.toUpperCase() + name.slice(1) : 'New event',
    date: toDateKey(date),
    startMinutes,
    endMinutes,
    calendarId: LOCAL_CALENDAR_ID,
  };
}

// ── Agenda ────────────────────────────────────────────────────────────────────

/**
 * How many agenda items fall on `dateKey`.
 *
 * "Agenda items" follows the Agenda view: stored events plus the read-only
 * scheduled-run overlay, across every calendar — the rail's visibility
 * checkboxes filter the grids, not the agenda. Counted from the same
 * `calendarViews` list the panel renders, so the sidebar's Calendar badge and
 * the panel can never disagree.
 */
export function agendaItemCountForDay(events: CalendarEvent[], tasks: TaskSchedule[], dateKey: string): number {
  return calendarViews(events, tasks).filter((event) => event.date === dateKey).length;
}

/** Upcoming events (from `fromKey`) grouped by day, in order. */
export function groupAgenda(views: CalendarEventView[], fromKey: string): AgendaGroup[] {
  const upcoming = views
    .filter((event) => event.date >= fromKey)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.startMinutes - b.startMinutes));

  const groups: AgendaGroup[] = [];
  for (const event of upcoming) {
    const last = groups[groups.length - 1];
    if (last && last.date === event.date) last.events.push(event);
    else groups.push({ date: event.date, events: [event] });
  }
  return groups;
}

// ── Inbox suggestions ─────────────────────────────────────────────────────────

/** Classification tags that suggest something worth putting on a calendar. */
const SUGGESTION_TAGS = new Set(['deadline', 'meeting', 'calendar', 'action']);

/** `Priya Nair <priya@x.io>` → `Priya Nair`; a bare address → its local part. */
export function senderName(from: string): string {
  const name = /^\s*"?([^"<]*?)"?\s*</.exec(from)?.[1]?.trim();
  if (name) return name;
  return from.split('@')[0] ?? from;
}

/**
 * The "From your inbox" cards.
 *
 * Derived from data the inbox AI has already produced — a summary's first
 * deadline, or a classification tag in `SUGGESTION_TAGS` — so a suggestion only
 * appears for a message the model actually read. Nothing is invented, and the
 * empty state is honest. Dismissed ids are remembered client-side by the store.
 */
export function suggestionsFromInbox(
  messages: InboxMessage[],
  summaries: Record<string, EmailAISummary>,
  tags: Record<string, EmailClassification>,
  dismissedIds: string[],
  limit = 5,
): InboxSuggestion[] {
  const dismissed = new Set(dismissedIds);
  const out: InboxSuggestion[] = [];

  for (const message of messages) {
    if (out.length >= limit) break;
    if (dismissed.has(message.id) || message.folder !== 'inbox') continue;

    const deadline = summaries[message.id]?.deadlines?.[0];
    const matchedTag = tags[message.id]?.tags?.find((tag) => SUGGESTION_TAGS.has(tag.toLowerCase()));
    if (!deadline && !matchedTag) continue;

    const who = senderName(message.from);
    out.push({
      id: message.id,
      title: deadline ? `Follow up: ${deadline}` : (message.subject ?? 'Follow up'),
      meta: deadline ? `Deadline · from ${who}` : `Tagged ${matchedTag} · from ${who}`,
      sourceSubject: message.subject ?? 'Linked email',
      durationMinutes: 30,
    });
  }

  return out;
}
