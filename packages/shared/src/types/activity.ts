// ============================================
// Activity Types
// ============================================

import type { GenerationTokenUsage } from './usage.js';
import type { WorkflowRun } from './workflows.js';

export type ActivityTone = 'green' | 'purple' | 'cyan' | 'amber' | 'pink' | 'red' | 'neutral';

/**
 * Outcome of the operation an event describes.
 *
 * Deliberately separate from `tone`: tone is a presentation colour (amber is
 * used for successful 3D generations as well as deletions), so it cannot answer
 * "did this succeed?". Rows written before this field existed carry no status,
 * and the Activity panel renders them as "unknown" instead of inferring one.
 */
export type ActivityStatus = 'success' | 'warning' | 'error' | 'info';

export interface ActivityEvent {
  id: string;
  type: string;
  title: string;
  message: string;
  tone: ActivityTone;
  /** Explicit outcome. Absent on rows recorded before instrumentation. */
  status?: ActivityStatus;
  /** Wall-clock duration of the measured operation. */
  durationMs?: number;
  /** Model/runtime ids, matching `UsageEvent`'s vocabulary. */
  modelId?: string;
  runtime?: string;
  /** Reported token counts only. Absent means "not reported", never zero. */
  tokens?: GenerationTokenUsage;
  /** Why the event failed, structured so the panel can group errors. */
  error?: string;
  /** Reuses the workflow-run union rather than inventing a second one. */
  trigger?: WorkflowRun['trigger'];
  entityType?: string;
  entityId?: string;
  createdAt: string;
  userId?: string;
  projectId?: string;
  workspaceId?: string;
  repoId?: string;
  sessionId?: string;
  environment?: string;
  attributes?: Record<string, unknown>;
  cost?: {
    model?: string;
    provider?: string;
    unit?: string;
    amount?: number;
    currency?: string;
  };
  flagKey?: string;
  flagVariation?: string;
  flagValue?: unknown;
  flagRule?: string;
}
