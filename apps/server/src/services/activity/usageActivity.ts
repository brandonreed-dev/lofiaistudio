import { defined, type ActivityEvent, type UsageEvent } from '@lofiaistudio/shared';

/**
 * Merge a measured usage row's telemetry into an activity event.
 *
 * Generation routes build one activity event per request from `measureUsage`'s
 * `onRecord`, so `durationMs`, `status`, `tokens`, `modelId`, `runtime` and
 * `error` always come from the same measurement the Dashboard aggregates — never
 * a second clock and never a guess.
 *
 * The caller supplies the human-facing fields (type/title/message/tone/status),
 * because those differ per route and per outcome; this helper only fills the
 * fields that must stay consistent with the usage row.
 */
export function withUsageFields(
  usage: UsageEvent,
  event: Omit<ActivityEvent, 'id' | 'createdAt'>,
): Omit<ActivityEvent, 'id' | 'createdAt'> {
  return {
    ...event,
    ...defined('durationMs', usage.durationMs),
    ...defined('modelId', usage.modelId),
    ...defined('runtime', usage.runtime),
    ...defined('tokens', usage.tokens),
    ...defined('error', usage.error),
  };
}
