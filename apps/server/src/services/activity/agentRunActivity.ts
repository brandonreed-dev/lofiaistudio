import { defined, type ActivityEvent, type ActivityStatus, type AgentRun } from '@lofiaistudio/shared';

/**
 * Turn a recorded agent run into an activity-log row.
 *
 * The sibling of `withUsageFields`, for the same reason: the Activity panel must
 * show the *same* numbers the Agents panel and the Dashboard aggregate, so
 * `durationMs`, `status`, `tokens`, `modelId`, `runtime` and `error` are copied
 * from the run row rather than measured again.
 *
 * Written by the recorder (not by each call site) so every surface that runs an
 * agent — chat, channel, room, schedule, manual — logs one row with no
 * duplication and no chance of one path forgetting to.
 */

/** The activity type for an outcome. `typeMeta()` in the panel labels `agent.*`. */
export function agentRunActivityType(status: AgentRun['status']): string {
  return `agent.run.${status}`;
}

/**
 * `AgentRun.trigger` → the activity log's trigger union.
 *
 * Only a cron schedule is genuinely a schedule; a message, a room turn or a
 * button press are all "someone asked". Reusing the workflow union keeps the
 * Activity panel's filter honest rather than inventing a second vocabulary.
 */
function activityTrigger(trigger: AgentRun['trigger']): NonNullable<ActivityEvent['trigger']> {
  return trigger === 'schedule' ? 'schedule' : 'manual';
}

const OUTCOME: Record<
  AgentRun['status'],
  { title: string; verb: string; tone: ActivityEvent['tone']; status: ActivityStatus }
> = {
  running: { title: 'agent run started', verb: 'started', tone: 'purple', status: 'info' },
  completed: { title: 'agent run completed', verb: 'completed', tone: 'green', status: 'success' },
  failed: { title: 'agent run failed', verb: 'failed', tone: 'red', status: 'error' },
  cancelled: { title: 'agent run cancelled', verb: 'was cancelled during', tone: 'amber', status: 'warning' },
};

/** The activity event for a finished run. `agentName` falls back to the agent id. */
export function agentRunActivityEvent(run: AgentRun, agentName: string): Omit<ActivityEvent, 'id' | 'createdAt'> {
  const outcome = OUTCOME[run.status];
  const what = run.label.trim() || 'a task';
  return {
    type: agentRunActivityType(run.status),
    title: outcome.title,
    message: `${agentName} ${outcome.verb} “${what}”.`,
    tone: outcome.tone,
    status: outcome.status,
    trigger: activityTrigger(run.trigger),
    entityType: 'agents',
    entityId: run.agentId,
    ...defined('durationMs', run.durationMs),
    ...defined('modelId', run.modelId),
    ...defined('runtime', run.runtime),
    ...defined('tokens', run.tokens),
    ...defined('error', run.error),
  };
}
