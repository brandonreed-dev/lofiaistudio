import { describe, expect, it } from 'vitest';
import { isTaskScheduleTrigger, scheduleTrigger, TASK_SCHEDULE_TRIGGERS } from './jobTriggers.js';

/**
 * The trigger rule.
 *
 * The union is trivial; what matters is `scheduleTrigger`, which decides what a *stored*
 * row means. Getting that wrong hides a job from every tab, which is the failure the
 * panel cannot recover from on its own.
 */

describe('TASK_SCHEDULE_TRIGGERS', () => {
  it('lists the three triggers in display order', () => {
    expect(TASK_SCHEDULE_TRIGGERS).toEqual(['schedule', 'event', 'manual']);
  });
});

describe('isTaskScheduleTrigger', () => {
  it('accepts the three triggers', () => {
    expect(isTaskScheduleTrigger('schedule')).toBe(true);
    expect(isTaskScheduleTrigger('event')).toBe(true);
    expect(isTaskScheduleTrigger('manual')).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isTaskScheduleTrigger('cron')).toBe(false);
    expect(isTaskScheduleTrigger('')).toBe(false);
    expect(isTaskScheduleTrigger(undefined)).toBe(false);
    expect(isTaskScheduleTrigger(null)).toBe(false);
    expect(isTaskScheduleTrigger(3)).toBe(false);
  });
});

describe('scheduleTrigger', () => {
  it('reads an absent trigger as a cron schedule', () => {
    // Every row written before the field existed is a schedule, and each must keep
    // appearing in the Scheduled tab.
    expect(scheduleTrigger({})).toBe('schedule');
    expect(scheduleTrigger({ trigger: undefined })).toBe('schedule');
  });

  it('passes a real trigger through', () => {
    expect(scheduleTrigger({ trigger: 'schedule' })).toBe('schedule');
    expect(scheduleTrigger({ trigger: 'event' })).toBe('event');
    expect(scheduleTrigger({ trigger: 'manual' })).toBe('manual');
  });

  it('falls back to a schedule for a value the union does not know', () => {
    // A row whose trigger matches no tab would vanish from the panel entirely; showing
    // it in the only tab that can act on it is the lesser failure.
    expect(scheduleTrigger({ trigger: 'cron' as never })).toBe('schedule');
    expect(scheduleTrigger({ trigger: '' as never })).toBe('schedule');
  });
});
