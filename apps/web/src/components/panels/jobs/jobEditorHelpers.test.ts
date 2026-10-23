import { describe, expect, it } from 'vitest';
import type { TaskSchedule } from '@lofiaistudio/shared';
import { isValidCron } from '@lofiaistudio/shared';
import {
  composeCron,
  defaultJobDraft,
  defaultScheduleSpec,
  draftFromSchedule,
  draftsDiffer,
  jobDraftProblem,
  schedulePayload,
  specFromCron,
} from './jobEditorHelpers';
import type { JobScheduleSpec } from './types';

/**
 * The editor's rules.
 *
 * Two of them are load-bearing:
 *
 *  - **Composition is clamped to the parser's field limits**, so the builder cannot produce
 *    an expression the server would reject — the rule the design mock had to encode by hand
 *    as `cronOK`.
 *  - **The payload names both target fields and writes `cron`/`event` only where they mean
 *    something**, because a `PUT` merges: a field left out keeps whatever was stored.
 */

const spec = (overrides: Partial<JobScheduleSpec>): JobScheduleSpec => ({ ...defaultScheduleSpec(), ...overrides });

const row = (overrides: Partial<TaskSchedule> = {}): TaskSchedule => ({
  id: 'job-1',
  name: 'Nightly',
  workflowId: 'w1',
  cron: '0 9 * * *',
  enabled: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

describe('defaultJobDraft', () => {
  it('starts on a scheduled workflow job, enabled, with nothing picked', () => {
    expect(defaultJobDraft()).toMatchObject({
      id: null,
      name: '',
      trigger: 'schedule',
      kind: 'workflow',
      targetId: '',
      event: '',
      enabled: true,
    });
  });

  it('starts on a schedule the parser accepts', () => {
    expect(isValidCron(composeCron(defaultJobDraft().schedule))).toBe(true);
  });
});

describe('composeCron', () => {
  it('composes each shape', () => {
    expect(composeCron(spec({ frequency: 'minutes', every: 15 }))).toBe('*/15 * * * *');
    expect(composeCron(spec({ frequency: 'hours', every: 4, atMinute: 30 }))).toBe('30 */4 * * *');
    expect(composeCron(spec({ frequency: 'daily', atTime: '06:05' }))).toBe('5 6 * * *');
    expect(composeCron(spec({ frequency: 'weekly', atTime: '09:00', days: [5, 1] }))).toBe('0 9 * * 1,5');
    expect(composeCron(spec({ frequency: 'monthly', atTime: '02:00', dayOfMonth: 1 }))).toBe('0 2 1 * *');
    expect(composeCron(spec({ frequency: 'custom', expression: '  0 6 1 * *  ' }))).toBe('0 6 1 * *');
  });

  it('falls back to Monday when a weekly job has no days', () => {
    expect(composeCron(spec({ frequency: 'weekly', atTime: '09:00', days: [] }))).toBe('0 9 * * 1');
  });

  it('clamps a value the field cannot hold', () => {
    // A minute step stops at 59 — `cron-parser` *accepts* a larger one but does not mean
    // what it reads as, which is why "every 4 hours" is written in the hour field.
    expect(composeCron(spec({ frequency: 'minutes', every: 240 }))).toBe('*/59 * * * *');
    expect(composeCron(spec({ frequency: 'minutes', every: 0 }))).toBe('*/1 * * * *');
    expect(composeCron(spec({ frequency: 'hours', every: 99, atMinute: 75 }))).toBe('59 */23 * * *');
    expect(composeCron(spec({ frequency: 'monthly', dayOfMonth: 99, atTime: '00:00' }))).toBe('0 0 31 * *');
  });

  it('falls back to 09:00 for an unreadable time', () => {
    expect(composeCron(spec({ frequency: 'daily', atTime: 'nonsense' }))).toBe('0 9 * * *');
  });

  it('always composes something the parser accepts', () => {
    for (const frequency of ['minutes', 'hours', 'daily', 'weekly', 'monthly'] as const) {
      expect(isValidCron(composeCron(spec({ frequency })))).toBe(true);
    }
  });
});

describe('specFromCron', () => {
  it('round-trips every shape the builder produces', () => {
    const specs: JobScheduleSpec[] = [
      spec({ frequency: 'minutes', every: 15 }),
      spec({ frequency: 'hours', every: 4, atMinute: 30 }),
      spec({ frequency: 'daily', atTime: '06:05' }),
      spec({ frequency: 'weekly', atTime: '09:00', days: [1, 3, 5] }),
      spec({ frequency: 'weekly', atTime: '09:30', days: [1, 2, 3, 4, 5] }),
      spec({ frequency: 'monthly', atTime: '02:00', dayOfMonth: 1 }),
    ];
    for (const original of specs) {
      const cron = composeCron(original);
      const recovered = specFromCron(cron);
      expect(recovered.frequency).toBe(original.frequency);
      expect(composeCron(recovered)).toBe(cron);
    }
  });

  it('keeps an expression it cannot describe as custom, rather than rewriting it', () => {
    for (const cron of ['0 6 1 * 1', '0-5 6 * * *', '0 6 * 12 *', '0 6 * * 1-3', 'nope', '']) {
      const recovered = specFromCron(cron);
      expect(recovered.frequency).toBe('custom');
      expect(recovered.expression).toBe(cron.trim());
    }
  });

  it('reads a missing expression as an empty custom one', () => {
    expect(specFromCron(undefined)).toMatchObject({ frequency: 'custom', expression: '' });
  });
});

describe('draftFromSchedule', () => {
  it('reads a workflow job', () => {
    expect(draftFromSchedule(row())).toMatchObject({
      id: 'job-1',
      name: 'Nightly',
      trigger: 'schedule',
      kind: 'workflow',
      targetId: 'w1',
      enabled: true,
      schedule: { frequency: 'daily', atTime: '09:00' },
    });
  });

  it('reads an agent-backed event-driven job', () => {
    const draft = draftFromSchedule(
      row({
        workflowId: undefined,
        agentId: 'a1',
        trigger: 'event',
        event: 'email.needs_reply',
        cron: undefined,
        enabled: false,
      }),
    );
    expect(draft).toMatchObject({
      kind: 'agent',
      targetId: 'a1',
      trigger: 'event',
      event: 'email.needs_reply',
      enabled: false,
    });
  });

  it('reads a legacy row with no trigger as a cron schedule', () => {
    expect(draftFromSchedule(row({ trigger: undefined }))).toMatchObject({ trigger: 'schedule', kind: 'workflow' });
  });

  it('ignores an event the catalogue does not know', () => {
    expect(draftFromSchedule(row({ event: 'workflow.run.exploded' as never })).event).toBe('');
  });

  it('edits a job that names nothing as a workflow job with no target', () => {
    expect(draftFromSchedule(row({ workflowId: undefined }))).toMatchObject({ kind: 'workflow', targetId: '' });
  });
});

describe('schedulePayload', () => {
  it('names both target fields, so a kind switch cannot leave a stale id', () => {
    // A `PUT` merges: omitting the other field would keep the id from the previous kind.
    expect(schedulePayload({ ...defaultJobDraft(), kind: 'agent', targetId: 'a1' })).toMatchObject({
      agentId: 'a1',
      workflowId: '',
    });
    expect(schedulePayload({ ...defaultJobDraft(), kind: 'workflow', targetId: 'w1' })).toMatchObject({
      workflowId: 'w1',
      agentId: '',
    });
  });

  it('writes a cron only for a scheduled job', () => {
    expect(schedulePayload(defaultJobDraft()).cron).toBe('0 9 * * *');
    expect(schedulePayload({ ...defaultJobDraft(), trigger: 'manual' }).cron).toBeUndefined();
    expect(schedulePayload({ ...defaultJobDraft(), trigger: 'event', event: 'runtime.offline' }).cron).toBeUndefined();
  });

  it('writes an event only for an event-driven job', () => {
    expect(schedulePayload({ ...defaultJobDraft(), trigger: 'event', event: 'runtime.offline' }).event).toBe(
      'runtime.offline',
    );
    // A leftover event on a scheduled job is not written, so the field never goes unread.
    expect(schedulePayload({ ...defaultJobDraft(), event: 'runtime.offline' }).event).toBeUndefined();
  });

  it('trims the name', () => {
    expect(schedulePayload({ ...defaultJobDraft(), name: '  Nightly  ' }).name).toBe('Nightly');
  });

  it('carries the enabled flag', () => {
    expect(schedulePayload({ ...defaultJobDraft(), enabled: false }).enabled).toBe(false);
  });
});

describe('draftsDiffer', () => {
  const baseline = draftFromSchedule(row());

  it('is clean for a row whose draft normalises the trigger it defaults to', () => {
    // The editor's baseline is a *draft*, not the raw row, so a legacy row's absent `trigger` is
    // normalised once and cannot make the form look edited the moment it opens.
    expect(draftsDiffer(baseline, draftFromSchedule(row({ trigger: undefined })))).toBe(false);
  });

  it('is dirty after a change', () => {
    expect(draftsDiffer({ ...baseline, name: 'Renamed' }, baseline)).toBe(true);
    expect(draftsDiffer({ ...baseline, enabled: false }, baseline)).toBe(true);
  });

  it('is dirty when the schedule changes', () => {
    expect(draftsDiffer({ ...baseline, schedule: { ...baseline.schedule, atTime: '10:00' } }, baseline)).toBe(true);
  });

  it('ignores a field the payload never writes', () => {
    // A leftover `event` from a trigger flip is not written for a scheduled job, so it must not
    // make the job look edited.
    expect(draftsDiffer({ ...baseline, event: 'runtime.offline' }, baseline)).toBe(false);
  });
});

describe('jobDraftProblem', () => {
  it('needs a name', () => {
    expect(jobDraftProblem(defaultJobDraft())).toBe('Give the job a name.');
    expect(jobDraftProblem({ ...defaultJobDraft(), name: '   ' })).toBe('Give the job a name.');
  });

  it('needs something to run, and says which kind', () => {
    expect(jobDraftProblem({ ...defaultJobDraft(), name: 'Nightly' })).toBe('Choose a workflow to run.');
    expect(jobDraftProblem({ ...defaultJobDraft(), name: 'Nightly', kind: 'agent' })).toBe('Choose an agent to run.');
    expect(jobDraftProblem({ ...defaultJobDraft(), name: 'Nightly', targetId: 'w1' })).toBeUndefined();
    expect(jobDraftProblem({ ...defaultJobDraft(), name: 'Nightly', kind: 'agent', targetId: 'a1' })).toBeUndefined();
  });

  it('needs an event for an event-driven job', () => {
    expect(jobDraftProblem({ ...defaultJobDraft(), name: 'Nightly', targetId: 'w1', trigger: 'event' })).toBe(
      'Choose the event this job listens for.',
    );
    expect(
      jobDraftProblem({
        ...defaultJobDraft(),
        name: 'Nightly',
        targetId: 'w1',
        trigger: 'event',
        event: 'runtime.offline',
      }),
    ).toBeUndefined();
  });

  it('needs a readable expression for a scheduled job', () => {
    expect(
      jobDraftProblem({
        ...defaultJobDraft(),
        name: 'Nightly',
        targetId: 'w1',
        schedule: spec({ frequency: 'custom', expression: 'nope' }),
      }),
    ).toContain('is not a schedule the Studio can run');
  });

  it('has nothing to say about a complete manual job', () => {
    expect(
      jobDraftProblem({ ...defaultJobDraft(), name: 'Nightly', targetId: 'w1', trigger: 'manual' }),
    ).toBeUndefined();
  });
});
