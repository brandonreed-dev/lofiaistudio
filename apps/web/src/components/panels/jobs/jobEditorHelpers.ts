import type { TaskSchedule } from '@lofiaistudio/shared';
import { CRON_FIELD_LIMITS, isJobEventType, isValidCron, scheduleTrigger } from '@lofiaistudio/shared';
import { jobKind } from './jobHelpers';
import type { JobDraft, JobScheduleSpec } from './types';

/**
 * The Jobs editor's rules: draft ↔ record, cron composition, and what counts as a problem.
 *
 * All pure, and therefore all unit-tested. The mock built its payload inside a click
 * handler, which is a payload nobody can test — and this one has a real hazard: a `PUT`
 * merges (`{ ...existing, ...patch }`), so a field left *out* of the payload keeps
 * whatever was stored. Every write here therefore names both target fields explicitly.
 */

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** `HH:MM` → its parts, clamped to the fields cron accepts. */
function parseTime(value: string): { hour: number; minute: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return { hour: 9, minute: 0 };
  return {
    hour: clamp(Number(match[1]), CRON_FIELD_LIMITS.hour.min, CRON_FIELD_LIMITS.hour.max),
    minute: clamp(Number(match[2]), CRON_FIELD_LIMITS.minute.min, CRON_FIELD_LIMITS.minute.max),
  };
}

/** The schedule a new job's builder starts on: every day at 09:00. */
export function defaultScheduleSpec(): JobScheduleSpec {
  return {
    frequency: 'daily',
    every: 15,
    atMinute: 0,
    atTime: '09:00',
    days: [1],
    dayOfMonth: 1,
    expression: '0 9 * * *',
  };
}

/** A blank draft: a scheduled workflow job, enabled, with nothing picked yet. */
export function defaultJobDraft(): JobDraft {
  return {
    id: null,
    name: '',
    trigger: 'schedule',
    kind: 'workflow',
    targetId: '',
    event: '',
    enabled: true,
    schedule: defaultScheduleSpec(),
  };
}

/**
 * The expression the builder's controls describe.
 *
 * Every value is clamped to `CRON_FIELD_LIMITS` — the same table the parser enforces — so
 * the builder cannot compose an expression the server would reject. The minute cap is the
 * one that matters: a step above 59 is *accepted* by `cron-parser` but does not mean what
 * it reads as, which is why "every 4 hours" is written in the hour field.
 */
export function composeCron(spec: JobScheduleSpec): string {
  switch (spec.frequency) {
    case 'minutes': {
      const every = clamp(spec.every, CRON_FIELD_LIMITS.minute.min + 1, CRON_FIELD_LIMITS.minute.max);
      return `*/${every} * * * *`;
    }
    case 'hours': {
      const every = clamp(spec.every, 1, CRON_FIELD_LIMITS.hour.max);
      const minute = clamp(spec.atMinute, CRON_FIELD_LIMITS.minute.min, CRON_FIELD_LIMITS.minute.max);
      return `${minute} */${every} * * *`;
    }
    case 'daily': {
      const { hour, minute } = parseTime(spec.atTime);
      return `${minute} ${hour} * * *`;
    }
    case 'weekly': {
      const { hour, minute } = parseTime(spec.atTime);
      const days = spec.days.length ? [...spec.days].sort((a, b) => a - b) : [1];
      return `${minute} ${hour} * * ${days.join(',')}`;
    }
    case 'monthly': {
      const { hour, minute } = parseTime(spec.atTime);
      const day = clamp(spec.dayOfMonth, CRON_FIELD_LIMITS.dayOfMonth.min, CRON_FIELD_LIMITS.dayOfMonth.max);
      return `${minute} ${hour} ${day} * *`;
    }
    case 'custom':
    default:
      return spec.expression.trim();
  }
}

/**
 * The builder's controls, recovered from a stored expression.
 *
 * Best effort, and deliberately so: it recognises exactly the shapes `composeCron`
 * produces and answers `custom` for anything else — a range, a month field, an
 * unreadable expression. `custom` keeps the raw text in `expression`, so editing a job
 * whose schedule the builder cannot describe never silently rewrites it.
 */
export function specFromCron(cron: string | undefined): JobScheduleSpec {
  const base = defaultScheduleSpec();
  const expression = (cron ?? '').trim();
  if (!expression || !isValidCron(expression)) return { ...base, frequency: 'custom', expression };

  const [minute = '', hour = '', dayOfMonth = '', month = '', dayOfWeek = ''] = expression.split(/\s+/);
  if (month !== '*') return { ...base, frequency: 'custom', expression };

  const minuteStep = /^\*\/(\d+)$/.exec(minute);
  if (minuteStep && hour === '*' && dayOfMonth === '*' && dayOfWeek === '*') {
    return { ...base, frequency: 'minutes', every: Number(minuteStep[1]), expression };
  }

  const minuteValue = /^\d+$/.test(minute) ? Number(minute) : null;
  const hourStep = /^\*\/(\d+)$/.exec(hour);
  if (minuteValue !== null && hourStep && dayOfMonth === '*' && dayOfWeek === '*') {
    return { ...base, frequency: 'hours', every: Number(hourStep[1]), atMinute: minuteValue, expression };
  }

  const hourValue = /^\d+$/.test(hour) ? Number(hour) : null;
  if (minuteValue === null || hourValue === null) return { ...base, frequency: 'custom', expression };

  const atTime = `${pad(hourValue)}:${pad(minuteValue)}`;
  if (dayOfMonth === '*' && dayOfWeek === '*') return { ...base, frequency: 'daily', atTime, expression };
  if (dayOfMonth === '*' && dayOfWeek === '1-5') {
    return { ...base, frequency: 'weekly', atTime, days: [1, 2, 3, 4, 5], expression };
  }
  if (dayOfMonth === '*' && /^[\d,]+$/.test(dayOfWeek)) {
    return { ...base, frequency: 'weekly', atTime, days: dayOfWeek.split(',').map(Number), expression };
  }
  if (/^\d+$/.test(dayOfMonth) && dayOfWeek === '*') {
    return { ...base, frequency: 'monthly', atTime, dayOfMonth: Number(dayOfMonth), expression };
  }
  return { ...base, frequency: 'custom', expression };
}

/** The draft for an existing job. */
export function draftFromSchedule(schedule: TaskSchedule): JobDraft {
  const kind = jobKind(schedule);
  return {
    id: schedule.id,
    name: schedule.name,
    trigger: scheduleTrigger(schedule),
    // A job that names neither is edited as a workflow job with no target, which is the
    // shape the "pick something to run" problem message points at.
    kind: kind === 'unconfigured' ? 'workflow' : kind,
    targetId: schedule.workflowId ?? schedule.agentId ?? '',
    event: isJobEventType(schedule.event) ? schedule.event : '',
    enabled: schedule.enabled,
    schedule: specFromCron(schedule.cron),
  };
}

/**
 * The record a draft writes.
 *
 * Three rules, each because a `PUT` merges rather than replaces:
 *
 *  - **Both target fields are named.** The kind decides which one holds the id, and the
 *    other is emptied — omitting it would keep a stale id from a previous kind, leaving a
 *    job that points at two things at once.
 *  - **`cron` is written only for a scheduled job.** A manual or event-triggered job has
 *    no schedule at all, which is why the field is optional on the record.
 *  - **`event` is written only for an event-triggered job.** A scheduled job that kept a
 *    leftover event would carry a field nothing reads.
 */
export function schedulePayload(draft: JobDraft): Partial<TaskSchedule> {
  const payload: Partial<TaskSchedule> = {
    name: draft.name.trim(),
    trigger: draft.trigger,
    enabled: draft.enabled,
  };

  if (draft.kind === 'workflow') {
    payload.workflowId = draft.targetId;
    payload.agentId = '';
  } else {
    payload.agentId = draft.targetId;
    payload.workflowId = '';
  }

  if (draft.trigger === 'schedule') payload.cron = composeCron(draft.schedule);
  if (draft.trigger === 'event' && draft.event) payload.event = draft.event;

  return payload;
}

/**
 * Whether two drafts would write different records.
 *
 * Compares the two *payloads* rather than the drafts, so a field the payload never writes — the
 * leftover `event` a trigger flip leaves behind, say — cannot make a job look edited when saving
 * it would change nothing.
 *
 * The editor calls this with its opening baseline, which is `draftFromSchedule(schedule)` for an
 * existing job and `defaultJobDraft()` for a new one. Comparing against a *draft* rather than the
 * raw row means a legacy row's absent `trigger` is normalised once, up front, instead of making the
 * form look edited the moment it opens.
 */
export function draftsDiffer(a: JobDraft, b: JobDraft): boolean {
  return JSON.stringify(schedulePayload(a)) !== JSON.stringify(schedulePayload(b));
}

/**
 * Why the draft cannot be saved, or `undefined` when it can.
 *
 * Total: it never throws, because it runs while the form is being typed into.
 */
export function jobDraftProblem(draft: JobDraft): string | undefined {
  if (!draft.name.trim()) return 'Give the job a name.';
  if (!draft.targetId) {
    return draft.kind === 'workflow' ? 'Choose a workflow to run.' : 'Choose an agent to run.';
  }
  if (draft.trigger === 'event' && !draft.event) return 'Choose the event this job listens for.';
  if (draft.trigger === 'schedule') {
    const cron = composeCron(draft.schedule);
    if (!isValidCron(cron)) return `“${cron}” is not a schedule the Studio can run.`;
  }
  return undefined;
}
