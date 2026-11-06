import { newId } from '@lofiaistudio/shared';
import { activityRepository } from '../repositories/index.js';
import { createLogger } from '../logger.js';
import {
  toolApprovalActivityEvent,
  type ToolApprovalOutcome,
  type ToolApprovalRecord,
} from '../activity/toolApprovalActivity.js';
import type { ToolApprovalKind } from '../../agentTools/toolPolicy.js';

const log = createLogger('agents');

/**
 * Log one approval decision.
 *
 * Written here rather than by the socket so the three outcomes are one function with one shape, and so a
 * logging failure can never decide a held call (the row is a record of the decision, not part of making
 * it). Never passed the call's arguments — see `toolApprovalActivity`.
 */
export function recordToolApproval(input: {
  outcome: ToolApprovalOutcome;
  agentId: string;
  agentName: string;
  toolName: string;
  kind: ToolApprovalKind;
  reason: string;
  sessionId?: string | undefined;
}): void {
  try {
    activityRepository.add({
      ...toolApprovalActivityEvent(input as ToolApprovalRecord),
      id: newId(),
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    log.warn(
      `Could not log approval ${input.outcome} for ${input.toolName}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}
