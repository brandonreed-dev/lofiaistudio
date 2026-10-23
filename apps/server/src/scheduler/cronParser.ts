/**
 * Cron scheduling for Studio tasks.
 *
 * The implementation moved to `@lofiaistudio/shared` (`cron.ts`) so the Jobs panel can
 * preview the next runs and describe an expression with the *same* code the scheduler
 * ticks on — the reason `dashboardRange.ts`, `roles.ts` and `authPolicy.ts` are shared.
 * A panel-local parser is exactly how the design mock's `cronOK`/`nextCron`/`human`
 * drifted from the server, and a schedule that runs at the wrong time is worse than one
 * that refuses to save.
 *
 * This module stays as the server's entry point so `scheduler/index.ts`, the
 * `taskSchedules` route validator and `cronParser.test.ts` keep their existing imports.
 */
export {
  computeNextRunAt,
  CRON_FIELD_LIMITS,
  CRON_FIELDS,
  CronExpressionError,
  describeCron,
  isValidCron,
  nextRuns,
  parseCron,
} from '@lofiaistudio/shared';

export type { CronField } from '@lofiaistudio/shared';
