// ============================================
// Skill Run Types
// ============================================

/**
 * What ran the skill.
 *
 * Recorded rather than inferred: the same skill is executed from three different
 * surfaces, and a "runs this week" figure is only meaningful if you can say which
 * of them produced the work. It is also what keeps two different questions apart —
 * *how often has this run* (`SkillRun`) and *what references it* (the derived
 * `usedBy` association).
 */
export type SkillRunTrigger = 'panel' | 'workflow' | 'agent';

/**
 * How a run ended.
 *
 * `skipped` is deliberately separate from both of the others: a workflow node whose
 * skill is disabled or missing did not fail — nothing was attempted — and counting
 * it as a failure would make a deliberately disabled skill look broken. It stays in
 * the total, so skipping can never improve a figure either.
 */
export type SkillRunStatus = 'completed' | 'failed' | 'skipped';

/**
 * One recorded skill execution.
 *
 * This is the `skillRuns` collection: the measurement behind the Skills panel's
 * figures. It exists because the numbers that panel used to show had no source —
 * `runs7d` was incremented only by the workflow runner's `skill` node (so an agent
 * tool call and the panel's own Test run were invisible), `usedBy` was
 * `Math.max(usedBy, 1)`, and `avgLatency` was a hand-typed string.
 *
 * Modelled on `AgentRun` and `UsageEvent` — same timing rule, same "reported only"
 * rule — because the three answer the same kind of question about different
 * subjects: usage measures a *generation request*, an agent run measures *an agent
 * doing work*, and this measures *a skill being executed*.
 */
export interface SkillRun {
  id: string;
  skillId: string;
  /**
   * The skill's name at the time it ran.
   *
   * Stored, not looked up: a run outlives the skill it names (a deleted skill must
   * not blank its own history), which is the same reason `AgentRun.label` and
   * `WorkflowRun.workflowName` are copied rather than joined.
   */
  skillName: string;
  trigger: SkillRunTrigger;
  status: SkillRunStatus;
  startedAt: string;
  /** Measured wall-clock time, exactly like `UsageEvent.durationMs`. */
  durationMs?: number;
  /** The HTTP response status, for a `http` skill. Absent for the other kinds. */
  httpStatus?: number;
  /** Why it failed. */
  error?: string;
  /** Workflow that ran it (`trigger: 'workflow'`). */
  workflowId?: string;
  /** The workflow *run* it belonged to, so a run drawer can name its origin. */
  workflowRunId?: string;
  /** The graph node that ran it. */
  nodeId?: string;
  /** Agent that called it as a tool (`trigger: 'agent'`). */
  agentId?: string;
  /** Chat session the agent call came from, when it came from one. */
  sessionId?: string;
  /**
   * The project the skill was used in, copied at run time (see `WorkflowRun.projectId` for why it
   * is copied rather than joined).
   */
  projectId?: string;
}
