import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SkillRun } from '@lofiaistudio/shared';

/**
 * The recorder is tested against an in-memory repository, like `usageRecorder` and
 * `agentRunRecorder`: the interesting behaviour is the *rules* — what is written, what
 * counts as a failure versus a skip, and that an unmeasured duration stays absent.
 */

const mocks = vi.hoisted(() => ({
  runs: [] as SkillRun[],
  activity: [] as Record<string, unknown>[],
  failActivity: false,
}));

vi.mock('../repositories/index.js', () => ({
  skillRunRepository: {
    list: () => mocks.runs,
    add: (run: SkillRun) => {
      mocks.runs.push(run);
      return run;
    },
    replace: (items: SkillRun[]) => {
      mocks.runs = items;
    },
  },
  activityRepository: {
    add: (event: Record<string, unknown>) => {
      if (mocks.failActivity) throw new Error('activity store is full');
      mocks.activity.push(event);
      return event;
    },
  },
}));

vi.mock('../logger.js', () => ({
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

const { measureSkillRun, recordSkillRun } = await import('./skillRunRecorder.js');

function last(): SkillRun {
  return mocks.runs[mocks.runs.length - 1]!;
}

beforeEach(() => {
  mocks.runs = [];
  mocks.activity = [];
  mocks.failActivity = false;
});

describe('recordSkillRun', () => {
  it('writes one row and derives the activity row from it', () => {
    recordSkillRun({
      skillId: 's1',
      skillName: 'domain.check_availability',
      trigger: 'panel',
      status: 'completed',
      durationMs: 412,
      httpStatus: 200,
    });

    expect(mocks.runs).toHaveLength(1);
    expect(last()).toMatchObject({
      skillId: 's1',
      skillName: 'domain.check_availability',
      trigger: 'panel',
      status: 'completed',
      durationMs: 412,
      httpStatus: 200,
    });
    expect(Number.isFinite(Date.parse(last().startedAt))).toBe(true);

    // The log row carries the run's own numbers rather than a second measurement.
    expect(mocks.activity[0]).toMatchObject({
      type: 'skill.run.completed',
      entityType: 'skills',
      entityId: 's1',
      status: 'success',
      trigger: 'manual',
      durationMs: 412,
    });
  });

  it('leaves an unmeasured duration absent rather than recording a zero', () => {
    // A workflow node whose skill is disabled: nothing was attempted, so there is no
    // duration to report — and `0` would read as "it ran instantly".
    recordSkillRun({ skillId: 's2', skillName: 'image.generate_sdxl', trigger: 'workflow', status: 'skipped' });

    expect('durationMs' in last()).toBe(false);
    expect(mocks.activity[0]).toMatchObject({ type: 'skill.run.skipped', status: 'warning', trigger: 'task' });
    expect('durationMs' in (mocks.activity[0] ?? {})).toBe(false);
  });

  it('records the project the caller resolved, and leaves it absent when it did not', () => {
    // The recorder cannot know the project: the same skill runs from a panel, an agent and a
    // workflow, and only the caller knows which one. Absent reads as Internal at panel time.
    recordSkillRun({
      skillId: 's3',
      skillName: 'text.summarize',
      trigger: 'panel',
      status: 'completed',
      projectId: 'project-lofiaistudio',
    });
    expect(last().projectId).toBe('project-lofiaistudio');

    recordSkillRun({ skillId: 's4', skillName: 'text.rewrite', trigger: 'panel', status: 'completed' });
    expect('projectId' in last()).toBe(false);
  });

  it('records a failure with its message', () => {
    recordSkillRun({
      skillId: 's3',
      skillName: 'web.search',
      trigger: 'agent',
      status: 'failed',
      durationMs: 90,
      error: 'HTTP 503',
    });

    expect(last()).toMatchObject({ status: 'failed', error: 'HTTP 503' });
    expect(mocks.activity[0]).toMatchObject({ type: 'skill.run.failed', status: 'error', error: 'HTTP 503' });
  });

  it('refuses a negative or non-finite duration', () => {
    // A clock glitch is not a measurement. Clamping it into a plausible `0` would put a
    // fabricated number into an average.
    recordSkillRun({ skillId: 's4', skillName: 'a', trigger: 'panel', status: 'completed', durationMs: -5 });
    expect('durationMs' in last()).toBe(false);

    recordSkillRun({ skillId: 's5', skillName: 'b', trigger: 'panel', status: 'completed', durationMs: Number.NaN });
    expect('durationMs' in last()).toBe(false);
  });

  it('keeps the provenance that says who ran it', () => {
    recordSkillRun({
      skillId: 's6',
      skillName: 'comfyui.KSampler',
      trigger: 'workflow',
      status: 'completed',
      workflowId: 'w1',
      workflowRunId: 'r1',
      nodeId: 'n1',
    });

    expect(last()).toMatchObject({ workflowId: 'w1', workflowRunId: 'r1', nodeId: 'n1' });
  });

  it('does not lose the run when the activity write fails', () => {
    mocks.failActivity = true;

    const run = recordSkillRun({ skillId: 's7', skillName: 'c', trigger: 'panel', status: 'completed' });

    expect(run.id).toBeTruthy();
    expect(mocks.runs).toHaveLength(1);
    expect(mocks.activity).toHaveLength(0);
  });
});

describe('measureSkillRun', () => {
  it('records a completed run with a measured duration and the reported status', async () => {
    const result = await measureSkillRun(
      { skillId: 's1', skillName: 'domain.check', trigger: 'panel', httpStatus: (r: { status: number }) => r.status },
      async () => ({ status: 200 }),
    );

    expect(result).toEqual({ status: 200 });
    expect(last()).toMatchObject({ status: 'completed', httpStatus: 200 });
    // Measured — a number, even when it rounds to 0 on a fast machine.
    expect(typeof last().durationMs).toBe('number');
  });

  it('records a fixed status when one is given', async () => {
    await measureSkillRun({ skillId: 's2', skillName: 'b', trigger: 'panel', httpStatus: 201 }, async () => null);

    expect(last().httpStatus).toBe(201);
  });

  it('records a failure with its error and re-throws', async () => {
    await expect(
      measureSkillRun({ skillId: 's3', skillName: 'c', trigger: 'agent', agentId: 'a1' }, async () => {
        throw new Error('connection refused');
      }),
    ).rejects.toThrow('connection refused');

    expect(last()).toMatchObject({ status: 'failed', error: 'connection refused', agentId: 'a1' });
    expect(typeof last().durationMs).toBe('number');
    expect(mocks.activity[0]).toMatchObject({ type: 'skill.run.failed', status: 'error' });
  });

  it('hands the recorded row to onRecord, with the result on success only', async () => {
    const seen: Array<{ status: string; hasResult: boolean }> = [];
    const meta = {
      skillId: 's4',
      skillName: 'd',
      trigger: 'panel' as const,
      onRecord: (run: SkillRun, result?: unknown) => seen.push({ status: run.status, hasResult: result !== undefined }),
    };

    await measureSkillRun(meta, async () => ({ ok: true }));
    await expect(measureSkillRun(meta, async () => Promise.reject(new Error('nope')))).rejects.toThrow('nope');

    expect(seen).toEqual([
      { status: 'completed', hasResult: true },
      { status: 'failed', hasResult: false },
    ]);
  });
});
