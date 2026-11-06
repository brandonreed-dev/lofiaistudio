import { newId } from '@lofiaistudio/shared';
import type { GenerationTokenUsage, Modality, UsageEvent, UsageSource } from '@lofiaistudio/shared';
import { usageEventRepository } from '../repositories/index.js';

/**
 * Recording and timing for generation usage.
 *
 * `recordUsage` is the single write path; `measureUsage` wraps the common
 * "time it, derive units/tokens, record success or failure, re-throw" shape so a
 * generation route does not hand-roll a try/catch around every adapter call.
 *
 * Tokens are only stored when the runtime reported them. A missing count is
 * deliberately different from zero — the Dashboard prints coverage rather than
 * pretending an unreported runtime produced nothing.
 */

export type UsageEventInput = Omit<UsageEvent, 'id' | 'createdAt'> & Partial<Pick<UsageEvent, 'id' | 'createdAt'>>;

export function recordUsage(input: UsageEventInput): UsageEvent {
  const event: UsageEvent = {
    id: input.id ?? newId(),
    createdAt: input.createdAt ?? new Date().toISOString(),
    modality: input.modality,
    operation: input.operation,
    source: input.source,
    status: input.status,
  };
  if (input.runtime) event.runtime = input.runtime;
  if (input.modelId) event.modelId = input.modelId;
  if (input.durationMs !== undefined) event.durationMs = Math.max(0, Math.round(input.durationMs));
  if (input.units !== undefined) event.units = input.units;
  if (input.tokens) event.tokens = input.tokens;
  if (input.estimatedCost !== undefined && input.estimatedCost > 0) {
    event.estimatedCost = input.estimatedCost;
  }
  if (input.error) event.error = input.error;

  usageEventRepository.add(event);
  return event;
}

/** What a measured call needs to know before it runs. */
export interface MeasuredUsage<T> {
  modality: Modality;
  operation: string;
  source: UsageSource;
  /** Fixed runtime id, or a selector over the result (e.g. `result.runtime`). */
  runtime?: string | ((result: T) => string | undefined);
  modelId?: string;
  estimatedCost?: number;
  /** A fixed count, or a selector over the result (e.g. `result.images.length`). */
  units?: number | ((result: T) => number | undefined);
  /** Reported counts, or a selector over the result. */
  tokens?: GenerationTokenUsage | ((result: T) => GenerationTokenUsage | undefined);
  /**
   * Called once with the recorded row — completed **or** failed. On success the
   * call's result is passed too, so the caller can keep using values that only
   * exist in the result (a video's frame count, a clip's duration).
   *
   * The Activity log uses this so a generation event carries the same
   * `durationMs`/`status`/`tokens` the Dashboard aggregates, measured once. A
   * failure reaches this callback too, which is what lets the log record an
   * error row for a request that returned a 500.
   */
  onRecord?: (event: UsageEvent, result?: T) => void;
}

function resolve<T, V>(value: V | ((result: T) => V) | undefined, result: T): V | undefined {
  return typeof value === 'function' ? (value as (result: T) => V)(result) : value;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Run `fn`, record one completed or failed usage event, and return/re-throw.
 *
 * A failed request still carries its duration: compute happened, and the
 * Dashboard's error rate needs the attempt.
 */
export async function measureUsage<T>(meta: MeasuredUsage<T>, fn: () => Promise<T>): Promise<T> {
  const { units: unitsSpec, tokens: tokensSpec, runtime: runtimeSpec, onRecord, ...rest } = meta;
  const startedAt = Date.now();

  try {
    const result = await fn();
    const units = resolve(unitsSpec, result);
    const tokens = resolve(tokensSpec, result);
    const runtime = resolve(runtimeSpec, result);
    const event = recordUsage({
      ...rest,
      ...(runtime ? { runtime } : {}),
      status: 'completed',
      durationMs: Date.now() - startedAt,
      ...(units !== undefined ? { units } : {}),
      ...(tokens ? { tokens } : {}),
    });
    onRecord?.(event, result);
    return result;
  } catch (error) {
    const event = recordUsage({
      ...rest,
      ...(typeof runtimeSpec === 'string' ? { runtime: runtimeSpec } : {}),
      status: 'failed',
      durationMs: Date.now() - startedAt,
      error: errorMessage(error),
    });
    onRecord?.(event);
    throw error;
  }
}

/**
 * Map `StudioResponse.usage` to the recorder's shape.
 *
 * Returns `undefined` when the response carried no counts, so a runtime that
 * reports nothing never looks like it produced zero tokens.
 */
export function tokensFromStudioUsage(usage?: {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}): GenerationTokenUsage | undefined {
  if (!usage) return undefined;
  const prompt = usage.prompt_tokens;
  const completion = usage.completion_tokens;
  if (prompt === undefined && completion === undefined && usage.total_tokens === undefined) {
    return undefined;
  }

  const sum = (prompt ?? 0) + (completion ?? 0);
  const total = usage.total_tokens ?? (sum > 0 ? sum : undefined);

  return {
    ...(prompt !== undefined ? { prompt } : {}),
    ...(completion !== undefined ? { completion } : {}),
    ...(total !== undefined ? { total } : {}),
  };
}
