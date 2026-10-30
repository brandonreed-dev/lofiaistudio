import type { ActivityEvent, ActivityStatus } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import type { ToolApprovalKind } from '../../agentTools/toolPolicy.js';

/**
 * Turn one approval decision into an activity row.
 *
 * The sibling of `agentRunActivity` and `skillRunActivity`, and it follows the same rule: the row says
 * what happened **once**, where it happened, and nothing it was not told. It carries the tool's name and
 * family in `attributes` rather than in the sentence, because the sentence is what a reader scans and
 * `_mgmt_skill_delete` is not a sentence.
 *
 * It deliberately carries **no arguments**. A held call's inputs can be a mailbox body or a project's
 * draft text, and this log is read by anyone who opens the Activity panel.
 */

export type ToolApprovalOutcome = 'requested' | 'granted' | 'skipped';

/** The activity type for an outcome. `typeMeta()` in the panel labels `agent.*`. */
export function toolApprovalActivityType(outcome: ToolApprovalOutcome): string {
  return `agent.approval.${outcome}`;
}

const OUTCOME: Record<
  ToolApprovalOutcome,
  { title: string; verb: string; tone: ActivityEvent['tone']; status: ActivityStatus }
> = {
  // A request is not a failure: it is the Studio refusing to act alone, so it reads as a warning.
  requested: { title: 'tool approval requested', verb: 'needs approval', tone: 'amber', status: 'warning' },
  granted: { title: 'tool approval granted', verb: 'was allowed to continue', tone: 'green', status: 'success' },
  skipped: { title: 'tool approval skipped', verb: 'skipped a held call', tone: 'amber', status: 'warning' },
};

export interface ToolApprovalRecord {
  outcome: ToolApprovalOutcome;
  /** The agent that asked, and the name to show for it. */
  agentId: string;
  agentName: string;
  toolName: string;
  kind: ToolApprovalKind;
  /** The policy's sentence, or the reason the call was skipped. */
  reason: string;
  sessionId?: string | undefined;
}

/** The activity event for one decision. */
export function toolApprovalActivityEvent(record: ToolApprovalRecord): Omit<ActivityEvent, 'id' | 'createdAt'> {
  const outcome = OUTCOME[record.outcome];
  return {
    type: toolApprovalActivityType(record.outcome),
    title: outcome.title,
    message: `${record.agentName} ${outcome.verb}: ${record.reason}`,
    tone: outcome.tone,
    status: outcome.status,
    entityType: 'agents',
    entityId: record.agentId,
    attributes: { toolName: record.toolName, kind: record.kind },
    ...defined('sessionId', record.sessionId),
  };
}
