import type { CalendarEvent, JobEventType } from '@lofiaistudio/shared';
import { createLogger } from '../logger.js';
import type { EmitJobEvent } from './jobEvents.js';

const log = createLogger('calendar-watchdog');

/**
 * "A calendar event starts in ten minutes", **edge-triggered**.
 *
 * The rule is a pure function over the stored events, so it is tested without a timer: an event is
 * due when its start is **inside** the lead window and it has not been announced. Two properties
 * carry the weight:
 *
 *  - **Once per event.** An event sits inside the ten-minute window for ten minutes, and a
 *    per-tick emit would run a listening job sixty times. The announced set is what makes it one.
 *  - **The key includes the start.** Moving an event to a later time makes a new key, so a
 *    rescheduled event is announced again — which is the behaviour a "leave for the meeting" job
 *    needs, and the reason the key is not just the id.
 *
 * An event that started while the server was down is **not** announced late: "starts in ten
 * minutes" would be a lie, and a job that reacted to it would run for a meeting already over.
 */

export const CALENDAR_LEAD_MS = 10 * 60 * 1000;
export const CALENDAR_WATCHDOG_INTERVAL_MS = 60_000;

/** How long an announced key is remembered. Long enough to cover any event's window. */
const ANNOUNCED_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * A key that changes when the event is moved.
 *
 * `id@date@startMinutes`, so a reschedule is a new key and a rename is not.
 */
export function calendarEventKey(event: CalendarEvent): string {
  return `${event.id}@${event.date}@${event.startMinutes}`;
}

/**
 * Local midnight + `startMinutes`, in epoch ms.
 *
 * Local, because `CalendarEvent.date` is a *local* calendar day and `startMinutes` is minutes from
 * local midnight — parsing it as UTC would shift every event by the machine's offset.
 */
export function calendarEventStart(event: CalendarEvent): number | undefined {
  const [year, month, day] = event.date.split('-').map(Number);
  if (!year || !month || !day || !Number.isFinite(event.startMinutes)) return undefined;
  return new Date(year, month - 1, day, 0, 0, 0, 0).getTime() + event.startMinutes * 60_000;
}

/**
 * The events that are entering the window and have not been announced.
 *
 * `announced` is anything with a `has` — a `Set<string>` or a `Map<string, number>` — so the caller
 * can choose whether to keep a timestamp alongside each key.
 */
export function dueCalendarEvents(
  events: CalendarEvent[],
  now: Date,
  announced: { has: (key: string) => boolean },
  leadMs: number = CALENDAR_LEAD_MS,
): CalendarEvent[] {
  const at = now.getTime();
  return events.filter((event) => {
    if (announced.has(calendarEventKey(event))) return false;
    const start = calendarEventStart(event);
    if (start === undefined) return false;
    const untilStart = start - at;
    return untilStart >= 0 && untilStart <= leadMs;
  });
}

export interface CalendarWatchdogDeps {
  /** `calendarEventRepository.list`, injectable so a test needs no store. */
  listEvents: () => CalendarEvent[];
  emit: EmitJobEvent;
  leadMs?: number;
  intervalMs?: number;
  now?: () => Date;
}

export interface CalendarWatchdog {
  /** One pass. Returns what it announced, which is usually nothing. */
  check: () => Promise<CalendarEvent[]>;
  start: () => void;
  stop: () => void;
}

export function createCalendarWatchdog(deps: CalendarWatchdogDeps): CalendarWatchdog {
  const leadMs = deps.leadMs ?? CALENDAR_LEAD_MS;
  const intervalMs = deps.intervalMs ?? CALENDAR_WATCHDOG_INTERVAL_MS;
  const now = deps.now ?? (() => new Date());
  /** Key → when it was announced, so the set can be pruned rather than growing for ever. */
  const announced = new Map<string, number>();
  let timer: ReturnType<typeof setInterval> | undefined;

  async function check(): Promise<CalendarEvent[]> {
    const at = now();
    for (const [key, when] of announced) {
      if (at.getTime() - when > ANNOUNCED_TTL_MS) announced.delete(key);
    }

    const due = dueCalendarEvents(deps.listEvents(), at, announced, leadMs);
    for (const event of due) {
      // Recorded before the emit, so a job that fails to start is not announced on every pass.
      announced.set(calendarEventKey(event), at.getTime());
      const start = calendarEventStart(event) ?? at.getTime();
      const type: JobEventType = 'calendar.event.starting';
      await deps.emit({
        type,
        payload: {
          eventId: event.id,
          name: event.name,
          date: event.date,
          startMinutes: event.startMinutes,
          endMinutes: event.endMinutes,
          calendarId: event.calendarId,
          minutesUntilStart: Math.max(0, Math.round((start - at.getTime()) / 60_000)),
        },
      });
    }

    return due;
  }

  return {
    check,

    start() {
      if (timer) return;
      timer = setInterval(() => {
        void check().catch((error) => {
          log.warn(`Calendar watchdog pass failed: ${error instanceof Error ? error.message : String(error)}`);
        });
      }, intervalMs);
      // Never the reason the process stays alive.
      timer.unref?.();
    },

    stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
    },
  };
}
