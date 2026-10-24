import { defined, type ActivityEvent, type ActivityStatus, type SkillRun } from '@lofiaistudio/shared';

/**
 * Turn a recorded skill run into an activity-log row.
 *
 * The sibling of `agentRunActivityEvent`, for the same reason: the Activity panel must
 * show the *same* numbers the Skills panel aggregates, so `durationMs`, `status` and
 * `error` are copied from the run row rather than measured a second time.
 *
 * Written by the recorder rather than by each call site, so every surface that
 * executes a skill — the panel's Test run, an agent's tool call, a workflow node —
 * logs one row with no chance of one path forgetting to.
 */

/** The activity type for an outcome. `activityCatalog` labels `skill.*`. */
export function skillRunActivityType(status: SkillRun['status']): string {
  return `skill.run.${status}`;
}

/**
 * `SkillRun.trigger` → the activity log's trigger union.
 *
 * Only the panel is a person pressing a button; an agent tool call and a workflow node
 * are both work the Studio did on its own, which the log calls `task`. Reusing the
 * workflow union keeps the Activity panel's filter honest instead of inventing a
 * second vocabulary (the `agentRunActivityEvent` rule).
 */
function activityTrigger(trigger: SkillRun['trigger']): NonNullable<ActivityEvent['trigger']> {
  return trigger === 'panel' ? 'manual' : 'task';
}

/** Where the run came from, in words — the log's message says who ran it. */
const ORIGIN: Record<SkillRun['trigger'], string> = {
  panel: 'run from the Skills panel',
  workflow: 'triggered by a workflow',
  agent: 'called by an agent',
};

const OUTCOME: Record<
  SkillRun['status'],
  { title: string; verb: string; tone: ActivityEvent['tone']; status: ActivityStatus }
> = {
  completed: { title: 'skill run completed', verb: 'completed', tone: 'green', status: 'success' },
  failed: { title: 'skill run failed', verb: 'failed', tone: 'red', status: 'error' },
  skipped: { title: 'skill run skipped', verb: 'was skipped', tone: 'amber', status: 'warning' },
};

/** The activity event for a finished run. `entityType: 'skills'` drives "Open in Skills". */
export function skillRunActivityEvent(run: SkillRun): Omit<ActivityEvent, 'id' | 'createdAt'> {
  const outcome = OUTCOME[run.status];
  return {
    type: skillRunActivityType(run.status),
    title: outcome.title,
    message: `${run.skillName} ${outcome.verb} — ${ORIGIN[run.trigger]}.`,
    tone: outcome.tone,
    status: outcome.status,
    trigger: activityTrigger(run.trigger),
    entityType: 'skills',
    entityId: run.skillId,
    ...defined('durationMs', run.durationMs),
    ...defined('error', run.error),
  };
}
