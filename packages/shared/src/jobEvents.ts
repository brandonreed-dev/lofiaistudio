/**
 * The events a job can be triggered by.
 *
 * A job with `trigger: 'event'` names one of these, and the dispatcher
 * (`apps/server/src/services/jobs/jobEventDispatcher.ts`) runs it when something in the
 * Studio emits it. The event's payload travels to the run as its `input`, so a
 * downstream node can read what happened rather than being told to guess.
 *
 * **`implemented` is a claim about the codebase, not an intention.** It is true only when
 * a source actually emits the event today; the panel's picker renders the implemented
 * subset only, because offering a trigger that can never fire is the "setting with no
 * effect" failure `docs/agents.md` documents for `TaskSchedule.agentId` — a field that
 * was stored, editable and never consulted.
 *
 * The catalogue is shared so the picker, the dispatcher's matching and the
 * `taskSchedules` validator cannot drift: a validator that accepts an event the
 * dispatcher never emits is a job that silently never runs.
 */

export type JobEventType =
  | 'workflow.run.failed'
  | 'workflow.run.completed'
  | 'agent.run.failed'
  | 'runtime.offline'
  | 'runtime.online'
  | 'webhook.received'
  | 'output.created'
  | 'task.assigned'
  | 'calendar.event.starting'
  | 'email.needs_reply';

export interface JobEventDef {
  id: JobEventType;
  /** What the panel shows in the picker and on the row. */
  label: string;
  /** True only while something actually emits it. */
  implemented: boolean;
}

/**
 * Every event a job can listen for, in the order the picker offers them.
 *
 * The first seven are the shapes the design mock listed, plus the two companions that
 * come from the same hook as the failures (`workflow.run.completed`, `runtime.online`) —
 * "when this finishes, do that" is the same emit site as "when this fails".
 *
 * `email.needs_reply` is emitted by `EmailAIService.classifyMessage`, which is the only writer
 * of a classification: the event costs no extra model call, and it asks the same shared rule
 * (`inboxRules.ts`) the Inbox's Priority tab does.
 */
export const JOB_EVENTS: readonly JobEventDef[] = [
  { id: 'workflow.run.failed', label: 'A workflow run fails', implemented: true },
  { id: 'workflow.run.completed', label: 'A workflow run finishes', implemented: true },
  { id: 'agent.run.failed', label: 'An agent run fails', implemented: true },
  { id: 'runtime.offline', label: 'A runtime goes offline', implemented: true },
  { id: 'runtime.online', label: 'A runtime comes back online', implemented: true },
  { id: 'webhook.received', label: 'A webhook is received', implemented: true },
  { id: 'output.created', label: 'A generation produces an output', implemented: true },
  { id: 'task.assigned', label: 'A Board task is assigned to an agent', implemented: true },
  { id: 'calendar.event.starting', label: 'A calendar event starts in 10 minutes', implemented: true },
  { id: 'email.needs_reply', label: 'A new email needs a reply', implemented: true },
];

/** Every event id, for validation. */
export const JOB_EVENT_TYPES: readonly JobEventType[] = JOB_EVENTS.map((event) => event.id);

/** The events a source emits today — all the picker may offer. */
export const IMPLEMENTED_JOB_EVENTS: readonly JobEventDef[] = JOB_EVENTS.filter((event) => event.implemented);

/** True when `value` is a known event id. */
export function isJobEventType(value: unknown): value is JobEventType {
  return typeof value === 'string' && (JOB_EVENT_TYPES as readonly string[]).includes(value);
}

/** The label for an event id, falling back to the id so a row never reads `undefined`. */
export function jobEventLabel(id: JobEventType): string {
  return JOB_EVENTS.find((event) => event.id === id)?.label ?? id;
}
