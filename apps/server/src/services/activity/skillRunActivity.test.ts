import { describe, expect, it } from 'vitest';
import type { SkillRun } from '@lofiaistudio/shared';
import { skillRunActivityEvent, skillRunActivityType } from './skillRunActivity.js';

/**
 * Tests for the skill-run → activity mapper.
 *
 * It was covered only indirectly, through the Skills panel's route assertions. The mapper is
 * where the log's *wording* lives — the origin sentence and the trigger vocabulary — so that is
 * what is pinned: every surface that executes a skill (the panel's Test run, an agent's tool
 * call, a workflow node) must log a sentence that says which one it was, without the log
 * inventing a second vocabulary for triggers.
 */

/** A recorded run; every optional field is left off unless a test asks for it. */
function run(overrides: Partial<SkillRun> = {}): SkillRun {
  return {
    id: 's1',
    skillId: 'skill-1',
    skillName: 'Fetch weather',
    trigger: 'panel',
    status: 'completed',
    startedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('skillRunActivityType', () => {
  it('names the outcome, so the catalog can label `skill.*`', () => {
    expect(skillRunActivityType('completed')).toBe('skill.run.completed');
    expect(skillRunActivityType('failed')).toBe('skill.run.failed');
    expect(skillRunActivityType('skipped')).toBe('skill.run.skipped');
  });
});

describe('skillRunActivityEvent', () => {
  it('describes a run from the panel, naming the skill and the origin', () => {
    expect(skillRunActivityEvent(run())).toMatchObject({
      type: 'skill.run.completed',
      title: 'skill run completed',
      message: 'Fetch weather completed — run from the Skills panel.',
      tone: 'green',
      status: 'success',
      entityType: 'skills',
      entityId: 'skill-1',
      // The panel's "Open in Skills" link is driven by this.
      trigger: 'manual',
    });
  });

  it('gives each outcome its own wording and tone', () => {
    expect(skillRunActivityEvent(run({ status: 'failed', error: 'HTTP 500' }))).toMatchObject({
      title: 'skill run failed',
      message: 'Fetch weather failed — run from the Skills panel.',
      tone: 'red',
      status: 'error',
      error: 'HTTP 500',
    });
    expect(skillRunActivityEvent(run({ status: 'skipped' }))).toMatchObject({
      title: 'skill run skipped',
      message: 'Fetch weather was skipped — run from the Skills panel.',
      tone: 'amber',
      status: 'warning',
    });
  });

  it('says which surface ran it, and calls only the panel a person', () => {
    // An agent tool call and a workflow node are work the Studio did on its own.
    expect(skillRunActivityEvent(run({ trigger: 'agent' }))).toMatchObject({
      message: 'Fetch weather completed — called by an agent.',
      trigger: 'task',
    });
    expect(skillRunActivityEvent(run({ trigger: 'workflow' }))).toMatchObject({
      message: 'Fetch weather completed — triggered by a workflow.',
      trigger: 'task',
    });
  });

  it('copies the run’s own duration and error, and leaves absent ones out', () => {
    const measured = skillRunActivityEvent(run({ durationMs: 120, httpStatus: 200 }));

    expect(measured).toMatchObject({ durationMs: 120 });

    const bare = skillRunActivityEvent(run());
    // Absent means "not measured", never zero.
    expect(bare).not.toHaveProperty('durationMs');
    expect(bare).not.toHaveProperty('error');
  });
});
