import { describe, expect, it } from 'vitest';
import type { TaskSchedule } from '@lofiaistudio/shared';
import { dueSchedules } from './dueSchedules.js';

/**
 * The cron tick's rule, as a pure function.
 *
 * This is where the trigger field earns its keep: a `manual` or an `event` job must never
 * be fired by the timer. The rule used to be a filter inline in `startTaskScheduler`,
 * where the only way to check it was to advance a 60-second interval and watch `fetch`.
 */

/** Local-time constructor, so expectations do not depend on the machine's timezone. */
const at = (hour: number, minute = 0) => new Date(2026, 0, 5, hour, minute, 0, 0);

const NOW = at(10, 30);

function schedule(overrides: Partial<TaskSchedule> & { id: string }): TaskSchedule {
  return {
    name: 'A job',
    workflowId: 'w1',
    cron: '0 6 * * *',
    enabled: true,
    // In the past, so the job is due unless a test says otherwise.
    nextRunAt: at(10, 0).toISOString(),
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const dueIds = (tasks: TaskSchedule[]) => dueSchedules(tasks, NOW).map((task) => task.id);

describe('dueSchedules', () => {
  it('returns a job whose next run has arrived', () => {
    expect(dueIds([schedule({ id: 'a' })])).toEqual(['a']);
  });

  it('leaves a job whose next run is still ahead', () => {
    expect(dueIds([schedule({ id: 'a', nextRunAt: at(11, 0).toISOString() })])).toEqual([]);
  });

  it('fires a job whose next run is exactly now', () => {
    expect(dueIds([schedule({ id: 'a', nextRunAt: NOW.toISOString() })])).toEqual(['a']);
  });

  it('skips a disabled job', () => {
    expect(dueIds([schedule({ id: 'a', enabled: false })])).toEqual([]);
  });

  it('never fires a manual or an event-triggered job', () => {
    // The point of the field: these are started by a person or by the dispatcher, so the
    // timer must leave them alone however due their timestamps look.
    expect(dueIds([schedule({ id: 'manual', trigger: 'manual' })])).toEqual([]);
    expect(dueIds([schedule({ id: 'event', trigger: 'event', event: 'webhook.received' })])).toEqual([]);
    expect(dueIds([schedule({ id: 'cron', trigger: 'schedule' })])).toEqual(['cron']);
  });

  it('treats an absent trigger as a schedule', () => {
    // Every row written before the field existed.
    expect(dueIds([schedule({ id: 'legacy' })])).toEqual(['legacy']);
  });

  it('treats an unrecognised trigger as a schedule rather than firing nothing', () => {
    expect(dueIds([schedule({ id: 'odd', trigger: 'cron' as never })])).toEqual(['odd']);
  });

  it('skips a job with no cron expression', () => {
    expect(dueIds([schedule({ id: 'a', cron: undefined })])).toEqual([]);
    expect(dueIds([schedule({ id: 'b', cron: '' })])).toEqual([]);
    expect(dueIds([schedule({ id: 'c', cron: '   ' })])).toEqual([]);
  });

  it('skips a job that names nothing to run', () => {
    expect(dueIds([schedule({ id: 'a', workflowId: undefined, agentId: undefined })])).toEqual([]);
  });

  it('runs an agent-backed job', () => {
    expect(dueIds([schedule({ id: 'a', workflowId: undefined, agentId: 'agent-1' })])).toEqual(['a']);
  });

  it('skips a job with no next run, or an unreadable one', () => {
    expect(dueIds([schedule({ id: 'a', nextRunAt: undefined })])).toEqual([]);
    // Fails closed: a malformed timestamp must not fire every tick.
    expect(dueIds([schedule({ id: 'b', nextRunAt: 'not a date' })])).toEqual([]);
  });

  it('narrows the cron so the caller can compute the next run', () => {
    const [first] = dueSchedules([schedule({ id: 'a' })], NOW);
    // `DueSchedule` is what makes `computeNextRunAt(task.cron)` typecheck in the tick.
    expect(typeof first?.cron).toBe('string');
  });

  it('returns every due job, in list order', () => {
    expect(dueIds([schedule({ id: 'a' }), schedule({ id: 'b', enabled: false }), schedule({ id: 'c' })])).toEqual([
      'a',
      'c',
    ]);
  });
});
