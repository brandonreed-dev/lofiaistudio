// ============================================
// Workflow Types
// ============================================

import type { JobStatus } from './jobs.js';

export type WorkflowNodeType =
  | 'trigger.schedule'
  | 'trigger.manual'
  | 'model.text'
  | 'model.image'
  | 'model.video'
  | 'model.audio.tts'
  | 'model.audio.stt'
  | 'skill'
  | 'output.note'
  | 'output.file'
  | 'output.database'
  | 'output.toast'
  | 'output.email'
  | 'logic.branch'
  | 'logic.loop'
  | 'logic.transform'
  | 'logic.merge'
  | 'utility.comment'
  | 'utility.subworkflow'
  | 'utility.http'
  /**
   * A reference to an agent rather than a model or a skill.
   *
   * The workflows palette has always emitted this type, but it was declared on
   * `ProjectNodeType` only, so `flowToWorkflow` had to cast a string into
   * `WorkflowNode['type']` and every saved agent node was technically invalid.
   * Declaring it here removes the cast.
   *
   * ⚠️ The runner does not execute it yet: an agent node currently produces no
   * output. The editor's Output tab says so rather than showing an empty box.
   */
  | 'agent.ref';

export interface WorkflowNode {
  id: string;
  type: WorkflowNodeType;
  label: string;
  x: number;
  y: number;
  config: Record<string, unknown>;
}

export interface WorkflowEdge {
  id: string;
  from: string;
  to: string;
  /**
   * Which arm of a `logic.branch` this edge leaves on: `'true'` or `'false'`.
   *
   * Optional, and an unlabelled edge means the "true" arm — so a graph drawn before branches executed
   * keeps following the same path it followed then. The runner reads it; nothing requires it.
   */
  label?: string;
}

export interface Workflow {
  id: string;
  name: string;
  description: string;
  project: string;
  category: string;
  enabled: boolean;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowRun {
  id: string;
  workflowId: string;
  workflowName: string;
  status: JobStatus;
  trigger: 'manual' | 'schedule' | 'task';
  startedAt: string;
  completedAt?: string;
  input?: Record<string, unknown>;
  output?: Record<string, unknown>;
  error?: string;
  toastMessages?: string[];
  costEstimate?: {
    provider: string;
    estimatedCost: number;
    currency: string;
  };
}

export interface WorkflowResult {
  id: string;
  workflowId: string;
  workflowName: string;
  runId: string;
  label: string;
  data: Record<string, unknown>;
  createdAt: string;
}

/**
 * A saved snapshot of a workflow.
 *
 * `versionNumber` is the **single** version counter. The type used to carry both
 * `version` and an optional `versionNumber`, so every reader had to defend with
 * `versionNumber ?? version` even though the only writer (the versions route)
 * always wrote `versionNumber`. It also carries the workflow metadata a restore
 * needs, which is why the route used to keep a private near-copy of this type.
 */
export interface WorkflowVersion {
  id: string;
  workflowId: string;
  /** Monotonic per-workflow version, starting at 1. */
  versionNumber: number;
  name?: string;
  description?: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  enabled?: boolean;
  message?: string;
  createdAt: string;
}
