// ============================================
// Usage Types
// ============================================

import type { Modality } from './modality.js';

/**
 * Token counts a runtime reported for one text request.
 *
 * Every field is optional because runtimes differ in what they expose:
 * Ollama reports prompt and completion counts, the built-in llama.cpp engine
 * reports completion tokens (from the generated chunks), and a cloud gateway
 * may report nothing at all. **Absent means "not reported"** — never zero.
 */
export interface GenerationTokenUsage {
  prompt?: number;
  completion?: number;
  total?: number;
}

/** Whether a generation request finished or failed. */
export type UsageStatus = 'completed' | 'failed';

/**
 * Which surface issued the request.
 *
 * This is recorded rather than inferred so the dashboard can be honest about
 * coverage: streamed Chat, workflow nodes and Inbox AI are different call paths,
 * and a runtime may report tokens on one and not another.
 */
export type UsageSource = 'api' | 'workflow' | 'chat' | 'channel' | 'inbox' | 'skill';

/**
 * One generation request, recorded for the Dashboard's analytics.
 *
 * Deliberately separate from `ActivityEvent`: the activity log is the
 * human-facing feed (titles, messages, tones), while usage rows are the
 * structured measurements the metrics endpoint aggregates. Mixing them would
 * both pollute the feed and make retentions/pruning a display concern.
 */
export interface UsageEvent {
  id: string;
  /** When the request finished — the instant the metric is bucketed by. */
  createdAt: string;
  modality: Modality;
  /** `chat` · `completion` · `text-to-image` · `transcribe` · `text-to-3d` … */
  operation: string;
  source: UsageSource;
  /** Local runtime id or cloud provider id, when known. */
  runtime?: string;
  modelId?: string;
  status: UsageStatus;
  /** Wall-clock time spent in the generation call. */
  durationMs?: number;
  /**
   * Completed output units: images, audio clips, video clips, 3D files.
   * A text response is not an asset, so text events leave this unset.
   */
  units?: number;
  /** Present only when the runtime reported counts (see `GenerationTokenUsage`). */
  tokens?: GenerationTokenUsage;
  /** Cloud only, USD, from `costEstimates.ts`. Local inference is free. */
  estimatedCost?: number;
  error?: string;
  /**
   * The project the request was made in, when the caller named one.
   *
   * Absent on rows recorded before projects scoped records — the Dashboard's coverage caption counts
   * them rather than pretending they belong to the selected project (docs/context/dashboard.md: a
   * figure with no measurement is not a zero, and an unattributed row is not this project's).
   */
  projectId?: string;
}
