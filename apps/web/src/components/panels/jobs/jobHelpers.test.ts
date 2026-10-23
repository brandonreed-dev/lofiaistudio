import { describe, expect, it } from 'vitest';
import type { Agent, AgentRun, TaskSchedule, Workflow, WorkflowRun } from '@lofiaistudio/shared';
import {
  filterRuns,
  groupRunsByDay,
  jobCadence,
  jobKind,
  jobKpis,
  jobLastRun,
  jobNextRun,
  jobReliability,
  jobRunDots,
  jobRunsFor,
  jobTabCounts,
  jobTargetName,
  jobsForTab,
  mergeJobRuns,
  nextRunLabel,
  runHeatmap,
  runStatusCounts,
  runWindow,
  runsInWindow,
  soonestNextRun,
  successRate,
  upcomingLanes,
} from './jobHelpers';
import type { JobRun } from './types';

/**
 * The panel's rules, without a DOM.
 *
 * The three that carry the most weight:
 *
 *  - **Merging the two run sources.** A schedule can name a workflow or an agent, and the
 *    runs land in different collections. Reading only `workflowRuns` — which the panel used
 *    to do — made every agent-backed job invisible in every figure.
 *  - **A figure with no measurement is not zero.** A rate with nothing finished is `null`
 *    (rendered `—`), a cancellation is excluded from the rate but kept in the total, and an
 *    average covers only the runs that reported a duration.
 *  - **The next run comes from the expression, not the stored timestamp**, so the card and
 *    the timeline cannot disagree with each other.
 *
 * Local-time constructors keep expectations timezone-independent.
 */

const at = (hour: number, minute = 0) => new Date(2026, 0, 5, hour, minute, 0, 0);
const iso = (hour: number, minute = 0) => at(hour, minute).toISOString();

/** 2026-01-05 is a Monday, so the heatmap's Monday-first row is index 0. */
const NOW = at(10, 30);

function schedule(overrides: Partial<TaskSchedule> & { id: string }): TaskSchedule {
  return {
    name: 'A job',
    workflowId: 'w1',
    cron: '0 6 * * *',
    enabled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/** Only `id` and `name` are read, so the rest of the record is not worth fabricating. */
const wf = (id: string, name: string) => ({ id, name }) as Workflow;
const ag = (id: string, name: string) => ({ id, name }) as Agent;

function wfRun(overrides: Partial<WorkflowRun> & { id: string }): WorkflowRun {
  return {
    workflowId: 'w1',
    workflowName: 'Daily Shorts',
    status: 'completed',
    trigger: 'task',
    startedAt: iso(6),
    completedAt: iso(6, 2),
    ...overrides,
  };
}

function agRun(overrides: Partial<AgentRun> & { id: string }): AgentRun {
  return {
    agentId: 'a1',
    label: 'Summarize my inbox',
    trigger: 'schedule',
    status: 'completed',
    modelId: 'gemma4:e4b',
    startedAt: iso(7),
    durationMs: 1500,
    ...overrides,
  };
}

const run = (overrides: Partial<JobRun> & { id: string }): JobRun => ({
  jobId: 'job-1',
  jobName: 'A job',
  kind: 'workflow',
  target: 'Daily Shorts',
  status: 'completed',
  trigger: 'schedule',
  startedAt: iso(6),
  durationMs: 1000,
  ...overrides,
});

describe('jobKind', () => {
  it('derives the kind from the record', () => {
    expect(jobKind(schedule({ id: 'a' }))).toBe('workflow');
    expect(jobKind(schedule({ id: 'b', workflowId: undefined, agentId: 'a1' }))).toBe('agent');
    expect(jobKind(schedule({ id: 'c', workflowId: undefined }))).toBe('unconfigured');
  });

  it('prefers the workflow when a job names both', () => {
    // `schedulePayload` never writes both, but a hand-written row can hold both.
    expect(jobKind(schedule({ id: 'a', agentId: 'a1' }))).toBe('workflow');
  });
});

describe('jobTargetName', () => {
  const workflows = [wf('w1', 'Daily Shorts')];
  const agents = [ag('a1', 'JAYNE')];

  it('resolves the name from the collection it lives in', () => {
    expect(jobTargetName(schedule({ id: 'a' }), workflows, agents)).toBe('Daily Shorts');
    expect(jobTargetName(schedule({ id: 'b', workflowId: undefined, agentId: 'a1' }), workflows, agents)).toBe('JAYNE');
  });

  it('says a deleted target is missing rather than showing a bare id', () => {
    expect(jobTargetName(schedule({ id: 'a', workflowId: 'gone' }), workflows, agents)).toBe('Missing workflow');
    expect(jobTargetName(schedule({ id: 'b', workflowId: undefined, agentId: 'gone' }), workflows, agents)).toBe(
      'Missing agent',
    );
  });

  it('says a job that names nothing is unconfigured', () => {
    expect(jobTargetName(schedule({ id: 'a', workflowId: undefined }), workflows, agents)).toBe('Nothing configured');
  });
});

describe('jobCadence', () => {
  it('describes a cron job with the shared describer', () => {
    expect(jobCadence(schedule({ id: 'a' }))).toBe('Every day at 6:00 AM');
  });

  it('says a manual job is on demand', () => {
    expect(jobCadence(schedule({ id: 'a', trigger: 'manual', cron: undefined }))).toBe('On demand');
  });

  it('names the event an event-driven job listens for', () => {
    expect(jobCadence(schedule({ id: 'a', trigger: 'event', event: 'runtime.offline', cron: undefined }))).toBe(
      'A runtime goes offline',
    );
  });

  it('says an event-driven job with no event has none', () => {
    expect(jobCadence(schedule({ id: 'a', trigger: 'event', cron: undefined }))).toBe('No event chosen');
  });

  it('says a scheduled job with no expression has none', () => {
    expect(jobCadence(schedule({ id: 'a', cron: undefined }))).toBe('No schedule set');
  });
});

describe('jobNextRun', () => {
  it('derives the next run from the expression', () => {
    expect(jobNextRun(schedule({ id: 'a' }), NOW)).toBe(new Date(2026, 0, 6, 6, 0).toISOString());
  });

  it('ignores a stale stored timestamp in favour of the expression', () => {
    // The stored value is only as fresh as the scheduler's last tick — and the
    // quick-create drawer used to write a flat "+30 minutes" guess.
    expect(jobNextRun(schedule({ id: 'a', nextRunAt: iso(11) }), NOW)).toBe(new Date(2026, 0, 6, 6, 0).toISOString());
  });

  it('falls back to the stored timestamp when the expression cannot be read', () => {
    // The scheduler's own answer is the only one left, and the card is not blank for a job
    // the tick has not disabled yet.
    expect(jobNextRun(schedule({ id: 'a', cron: 'nope', nextRunAt: iso(11) }), NOW)).toBe(iso(11));
    expect(jobNextRun(schedule({ id: 'b', cron: 'nope' }), NOW)).toBeNull();
  });

  it('has no next run for a disabled job', () => {
    expect(jobNextRun(schedule({ id: 'a', enabled: false }), NOW)).toBeNull();
  });

  it('has no next run for a manual or event-driven job', () => {
    expect(jobNextRun(schedule({ id: 'a', trigger: 'manual', cron: undefined }), NOW)).toBeNull();
    expect(jobNextRun(schedule({ id: 'b', trigger: 'event', cron: undefined }), NOW)).toBeNull();
  });
});

describe('soonestNextRun and nextRunLabel', () => {
  it('picks the soonest job the tick will fire', () => {
    const schedules = [
      schedule({ id: 'late', cron: '0 20 * * *' }),
      schedule({ id: 'soon', cron: '0 11 * * *' }),
      schedule({ id: 'off', enabled: false, cron: '0 10 * * *' }),
    ];
    expect(soonestNextRun(schedules, NOW)).toBe(at(11).getTime());
    expect(nextRunLabel(schedules, NOW)).toBe('in 30m');
  });

  it('has no label when nothing is scheduled', () => {
    expect(soonestNextRun([schedule({ id: 'off', enabled: false })], NOW)).toBeNull();
    expect(nextRunLabel([], NOW)).toBeNull();
  });
});

describe('mergeJobRuns', () => {
  const schedules = [
    schedule({ id: 'job-1' }),
    schedule({ id: 'job-2', workflowId: undefined, agentId: 'a1', name: 'Inbox digest' }),
  ];
  const agents = [ag('a1', 'JAYNE')];

  it('correlates a workflow run with the schedule that started it', () => {
    const runs = mergeJobRuns([wfRun({ id: 'r1', input: { taskId: 'job-1' } })], [], schedules, agents);
    expect(runs[0]).toMatchObject({
      id: 'r1',
      jobId: 'job-1',
      jobName: 'A job',
      kind: 'workflow',
      target: 'Daily Shorts',
      trigger: 'schedule',
      durationMs: 120_000,
    });
  });

  it('correlates an agent run with the schedule that started it', () => {
    // The correlation the panel was missing: agent-backed jobs record in `agentRuns`.
    const runs = mergeJobRuns([], [agRun({ id: 'r2', scheduleId: 'job-2' })], schedules, agents);
    expect(runs[0]).toMatchObject({
      id: 'r2',
      jobId: 'job-2',
      jobName: 'Inbox digest',
      kind: 'agent',
      target: 'JAYNE',
      durationMs: 1500,
    });
  });

  it('keeps an orphaned run, under its own name', () => {
    // The job was deleted, so the run has no schedule to point at — but it is still
    // history, and the drawer would otherwise have nothing to show.
    const runs = mergeJobRuns(
      [wfRun({ id: 'r3' })],
      [agRun({ id: 'r4', scheduleId: 'deleted', label: 'A removed job' })],
      schedules,
      agents,
    );
    expect(runs.map((entry) => [entry.id, entry.jobId, entry.jobName])).toEqual([
      ['r4', null, 'A removed job'],
      ['r3', null, 'Daily Shorts'],
    ]);
  });

  it('takes the trigger from the job, and from the run when the job is gone', () => {
    const manual = [schedule({ id: 'job-3', trigger: 'manual', cron: undefined })];
    expect(
      mergeJobRuns([wfRun({ id: 'r5', input: { taskId: 'job-3' }, trigger: 'task' })], [], manual, agents)[0]?.trigger,
    ).toBe('manual');
    // An orphaned workflow run the scheduler fired records `'task'`.
    expect(mergeJobRuns([wfRun({ id: 'r6', trigger: 'task' })], [], [], agents)[0]?.trigger).toBe('schedule');
    expect(mergeJobRuns([wfRun({ id: 'r7', trigger: 'manual' })], [], [], agents)[0]?.trigger).toBe('manual');
  });

  it('sorts newest first across both sources', () => {
    const runs = mergeJobRuns(
      [wfRun({ id: 'early', startedAt: iso(6) })],
      [agRun({ id: 'late', startedAt: iso(9) })],
      schedules,
      agents,
    );
    expect(runs.map((entry) => entry.id)).toEqual(['late', 'early']);
  });

  it('leaves the duration null for a run still in flight', () => {
    const runs = mergeJobRuns([wfRun({ id: 'r8', status: 'running', completedAt: undefined })], [], schedules, agents);
    expect(runs[0]?.durationMs).toBeNull();
  });
});

describe('jobRunsFor and jobLastRun', () => {
  const job = schedule({ id: 'job-1' });
  const runs = [
    run({ id: 'a', jobId: 'job-1', startedAt: iso(9) }),
    run({ id: 'b', jobId: 'job-2', startedAt: iso(8) }),
    run({ id: 'c', jobId: 'job-1', startedAt: iso(7) }),
  ];

  it('selects one job\u2019s runs', () => {
    expect(jobRunsFor(job, runs).map((entry) => entry.id)).toEqual(['a', 'c']);
  });

  it('takes the newest as the last run', () => {
    expect(jobLastRun(job, runs)?.id).toBe('a');
  });

  it('has no last run for a job that never ran', () => {
    expect(jobLastRun(schedule({ id: 'never' }), runs)).toBeUndefined();
  });
});

describe('jobRunDots', () => {
  it('pads the empty slots, so a young job does not look like a failing one', () => {
    const job = schedule({ id: 'job-1' });
    const runs = [
      run({ id: 'a', jobId: 'job-1', status: 'failed' }),
      run({ id: 'b', jobId: 'job-1', status: 'completed' }),
    ];
    // Oldest first, padded on the left with `null`.
    expect(jobRunDots(job, runs, 5)).toEqual([null, null, null, 'completed', 'failed']);
  });

  it('keeps only the most recent runs', () => {
    const job = schedule({ id: 'job-1' });
    const runs = [1, 2, 3].map((index) =>
      run({ id: `r${index}`, jobId: 'job-1', status: index === 1 ? 'failed' : 'completed' }),
    );
    expect(jobRunDots(job, runs, 2)).toEqual(['completed', 'failed']);
  });
});

describe('filterRuns and runStatusCounts', () => {
  const runs = [
    run({ id: 'r1', jobId: 'job-1', jobName: 'Shorts', target: 'Daily Shorts', status: 'completed' }),
    run({ id: 'r2', jobId: 'job-2', jobName: 'Inbox digest', target: 'JAYNE', status: 'failed' }),
    run({ id: 'r3', jobId: 'job-2', jobName: 'Inbox digest', target: 'JAYNE', status: 'cancelled' }),
  ];

  it('filters by status', () => {
    expect(filterRuns(runs, { status: 'failed', jobId: '', query: '' }).map((entry) => entry.id)).toEqual(['r2']);
    expect(filterRuns(runs, { status: 'all', jobId: '', query: '' })).toHaveLength(3);
  });

  it('filters by job', () => {
    expect(filterRuns(runs, { status: 'all', jobId: 'job-2', query: '' }).map((entry) => entry.id)).toEqual([
      'r2',
      'r3',
    ]);
  });

  it('searches the job, the target and the run id', () => {
    expect(filterRuns(runs, { status: 'all', jobId: '', query: 'shorts' }).map((entry) => entry.id)).toEqual(['r1']);
    expect(filterRuns(runs, { status: 'all', jobId: '', query: 'jayne' }).map((entry) => entry.id)).toEqual([
      'r2',
      'r3',
    ]);
    expect(filterRuns(runs, { status: 'all', jobId: '', query: 'r3' }).map((entry) => entry.id)).toEqual(['r3']);
  });

  it('combines the three filters', () => {
    expect(filterRuns(runs, { status: 'cancelled', jobId: 'job-2', query: 'inbox' }).map((entry) => entry.id)).toEqual([
      'r3',
    ]);
  });

  it('counts every status, including the ones with no runs', () => {
    expect(runStatusCounts(runs)).toEqual({ pending: 0, running: 0, completed: 1, failed: 1, cancelled: 1 });
    expect(runStatusCounts([])).toEqual({ pending: 0, running: 0, completed: 0, failed: 0, cancelled: 0 });
  });
});

describe('groupRunsByDay', () => {
  it('labels today and yesterday, and dates the rest', () => {
    const runs = [
      run({ id: 'today', startedAt: at(9).toISOString() }),
      run({ id: 'yesterday', startedAt: new Date(2026, 0, 4, 9).toISOString() }),
      run({ id: 'older', startedAt: new Date(2026, 0, 2, 9).toISOString() }),
    ];
    expect(groupRunsByDay(runs, NOW).map((group) => [group.key, group.label, group.runs.map((r) => r.id)])).toEqual([
      ['2026-01-05', 'Today', ['today']],
      ['2026-01-04', 'Yesterday', ['yesterday']],
      // 2026-01-02 is a Friday.
      ['2026-01-02', 'Friday, Jan 2', ['older']],
    ]);
  });

  it('keeps an unreadable timestamp rather than dropping the row', () => {
    const groups = groupRunsByDay([run({ id: 'odd', startedAt: 'not a date' })], NOW);
    expect(groups.map((group) => [group.key, group.label])).toEqual([['unknown', 'Unknown date']]);
  });
});

describe('upcomingLanes', () => {
  it('lists the runs a scheduled job will fire inside the window', () => {
    const lanes = upcomingLanes([schedule({ id: 'a', cron: '*/30 * * * *' })], NOW);
    // 10:30 → 11:00, 11:30 … 10:30 the next day: 48 half-hour slots.
    expect(lanes).toHaveLength(1);
    expect(lanes[0]?.times).toHaveLength(48);
    expect(lanes[0]?.times[0]).toBe(at(11).getTime());
    expect(lanes[0]?.truncated).toBe(false);
  });

  it('includes a job whose only run in the window is tomorrow', () => {
    expect(upcomingLanes([schedule({ id: 'a' })], NOW)[0]?.times).toEqual([at(6).getTime() + 86_400_000]);
  });

  it('caps a dense schedule and says it is truncated', () => {
    // A minute-by-minute job has 1,440 runs in a day; drawing 200 and claiming that is all
    // would show a band that stops after three hours.
    const lanes = upcomingLanes([schedule({ id: 'a', cron: '* * * * *' })], NOW);
    expect(lanes[0]?.times).toHaveLength(200);
    expect(lanes[0]?.truncated).toBe(true);
  });

  it('gives no lane to a job the tick will not fire', () => {
    const schedules = [
      schedule({ id: 'off', enabled: false }),
      schedule({ id: 'manual', trigger: 'manual', cron: undefined }),
      schedule({ id: 'event', trigger: 'event', cron: undefined }),
      schedule({ id: 'broken', cron: 'nope' }),
      schedule({ id: 'scheduled', cron: '0 6 * * *' }),
    ];
    expect(upcomingLanes(schedules, NOW).map((lane) => lane.jobId)).toEqual(['scheduled']);
  });
});

describe('runWindow and runsInWindow', () => {
  it('covers seven days ending now', () => {
    const window = runWindow(NOW);
    expect(window.to).toBe(NOW.getTime());
    expect(window.from).toBe(NOW.getTime() - 7 * 86_400_000);
  });

  it('keeps only the runs inside the bounds', () => {
    const runs = [
      run({ id: 'inside', startedAt: new Date(2026, 0, 3, 6).toISOString() }),
      run({ id: 'before', startedAt: new Date(2025, 11, 1, 6).toISOString() }),
      run({ id: 'unreadable', startedAt: 'not a date' }),
    ];
    const window = runWindow(NOW);
    expect(runsInWindow(runs, window.from, window.to).map((entry) => entry.id)).toEqual(['inside']);
  });
});

describe('successRate', () => {
  it('divides completed by the runs that finished', () => {
    const runs = [
      run({ id: 'a', status: 'completed' }),
      run({ id: 'b', status: 'failed' }),
      run({ id: 'c', status: 'failed' }),
      run({ id: 'd', status: 'completed' }),
    ];
    expect(successRate(runs)).toEqual({ rate: 50, finished: 4 });
  });

  it('leaves a cancellation out of the denominator but keeps it in the total', () => {
    // Pressing Stop must not flatter a quality figure, and must not be hidden either.
    const runs = [run({ id: 'a', status: 'completed' }), run({ id: 'b', status: 'cancelled' })];
    expect(successRate(runs)).toEqual({ rate: 100, finished: 1 });
  });

  it('has no rate when nothing finished', () => {
    expect(successRate([run({ id: 'a', status: 'running' })]).rate).toBeNull();
    expect(successRate([]).rate).toBeNull();
  });
});

describe('jobKpis', () => {
  const schedules = [schedule({ id: 'job-1' }), schedule({ id: 'job-2', enabled: false })];

  it('reports the six figures in order', () => {
    expect(jobKpis(schedules, [], NOW).map((kpi) => kpi.id)).toEqual([
      'active',
      'runs',
      'success',
      'duration',
      'next',
      'failed',
    ]);
  });

  it('measures a window with runs in it', () => {
    const runs = [
      run({ id: 'a', status: 'completed', durationMs: 1000, startedAt: at(6).toISOString() }),
      run({ id: 'b', status: 'completed', durationMs: 3000, startedAt: new Date(2026, 0, 4, 6).toISOString() }),
      run({ id: 'c', status: 'failed', durationMs: 2000, startedAt: new Date(2026, 0, 3, 6).toISOString() }),
      run({ id: 'd', status: 'cancelled', durationMs: 500, startedAt: new Date(2026, 0, 2, 6).toISOString() }),
    ];
    const byId = Object.fromEntries(jobKpis(schedules, runs, NOW).map((kpi) => [kpi.id, kpi]));

    expect(byId.active?.value).toBe('1 / 2');
    expect(byId.runs?.value).toBe('4');
    // 2 of 3 that finished — the cancellation is not in the denominator.
    expect(byId.success?.value).toBe('66.7%');
    expect(byId.success?.coverage).toBe('3 of 4 finished');
    // The mean of the four reported durations.
    expect(byId.duration?.value).toBe('1.6s');
    expect(byId.duration?.coverage).toBe('measured 4 of 4');
    expect(byId.next?.value).toBe('in 19h 30m');
    expect(byId.failed?.value).toBe('1');
  });

  it('shows a dash rather than a zero for a figure nothing measured', () => {
    const byId = Object.fromEntries(jobKpis(schedules, [], NOW).map((kpi) => [kpi.id, kpi]));

    expect(byId.runs?.value).toBe('0');
    expect(byId.success?.value).toBe('—');
    expect(byId.success?.coverage).toBe('0 of 0 finished');
    expect(byId.duration?.value).toBe('—');
    expect(byId.duration?.coverage).toBe('measured 0 of 0');
    expect(byId.failed?.value).toBe('0');
  });

  it('has no delta without a previous window to compare against', () => {
    const runs = [run({ id: 'a', startedAt: at(6).toISOString() })];
    const byId = Object.fromEntries(jobKpis(schedules, runs, NOW).map((kpi) => [kpi.id, kpi]));
    expect(byId.runs?.delta).toBeNull();
    expect(byId.failed?.delta).toBeNull();
  });

  it('marks a fall as the good direction for the failing figures', () => {
    const byId = Object.fromEntries(jobKpis(schedules, [], NOW).map((kpi) => [kpi.id, kpi]));
    expect(byId.failed?.inverse).toBe(true);
    expect(byId.duration?.inverse).toBe(true);
    expect(byId.runs?.inverse).toBeUndefined();
  });

  it('has no next run when nothing is scheduled', () => {
    const byId = Object.fromEntries(jobKpis([schedule({ id: 'off', enabled: false })], [], NOW).map((k) => [k.id, k]));
    expect(byId.next?.value).toBe('—');
  });
});

describe('runHeatmap', () => {
  it('buckets runs by weekday and hour, Monday first', () => {
    const runs = [
      // 2026-01-05 is a Monday, 2026-01-04 a Sunday.
      run({ id: 'mon-am', startedAt: at(6).toISOString() }),
      run({ id: 'mon-am-failed', status: 'failed', startedAt: at(6, 30).toISOString() }),
      run({ id: 'sun-am', startedAt: new Date(2026, 0, 4, 9).toISOString() }),
    ];
    const map = runHeatmap(runs, NOW);

    expect(map.cells[0]?.[6]).toEqual({ runs: 2, failed: 1 });
    expect(map.cells[6]?.[9]).toEqual({ runs: 1, failed: 0 });
    expect(map.max).toBe(2);
    expect(map.total).toBe(3);
  });

  it('ignores a run outside the window', () => {
    const map = runHeatmap([run({ id: 'old', startedAt: new Date(2025, 11, 1, 6).toISOString() })], NOW);
    expect(map.total).toBe(0);
    expect(map.max).toBe(1);
  });

  it('is empty, not broken, with no runs at all', () => {
    const map = runHeatmap([], NOW);
    expect(map.total).toBe(0);
    expect(map.cells).toHaveLength(7);
    expect(map.cells[0]).toHaveLength(24);
  });
});

describe('jobReliability', () => {
  const schedules = [schedule({ id: 'job-1' }), schedule({ id: 'job-2' }), schedule({ id: 'job-3' })];
  const runs = [
    run({ id: 'a', jobId: 'job-1', status: 'completed' }),
    run({ id: 'b', jobId: 'job-1', status: 'failed' }),
    run({ id: 'c', jobId: 'job-3', status: 'cancelled' }),
  ];

  it('reports a rate per job that has run, busiest first', () => {
    expect(jobReliability(schedules, runs)).toEqual([
      { jobId: 'job-1', name: 'A job', runs: 2, successRate: 50 },
      // A cancellation is not a failure, so this job has no rate rather than 0%.
      { jobId: 'job-3', name: 'A job', runs: 1, successRate: null },
    ]);
  });

  it('leaves out a job that has never run', () => {
    expect(jobReliability(schedules, runs).map((row) => row.jobId)).not.toContain('job-2');
  });

  it('is empty when nothing has run', () => {
    expect(jobReliability(schedules, [])).toEqual([]);
  });
});

describe('jobsForTab and jobTabCounts', () => {
  const schedules = [
    schedule({ id: 'legacy' }),
    schedule({ id: 'scheduled', trigger: 'schedule' }),
    schedule({ id: 'event', trigger: 'event', event: 'runtime.offline', cron: undefined }),
    schedule({ id: 'manual', trigger: 'manual', cron: undefined }),
  ];

  it('lists a tab\u2019s jobs, with an unknown trigger falling into Scheduled', () => {
    // A row whose trigger matches no tab must not vanish from the panel.
    const withOdd = [...schedules, schedule({ id: 'odd', trigger: 'cron' as never })];
    expect(jobsForTab(withOdd, 'schedule').map((job) => job.id)).toEqual(['legacy', 'scheduled', 'odd']);
    expect(jobsForTab(withOdd, 'event').map((job) => job.id)).toEqual(['event']);
    expect(jobsForTab(withOdd, 'manual').map((job) => job.id)).toEqual(['manual']);
  });

  it('has no jobs of its own on History', () => {
    expect(jobsForTab(schedules, 'history')).toEqual([]);
  });

  it('counts jobs per trigger, and the runs on History', () => {
    expect(jobTabCounts(schedules, 7)).toEqual({ schedule: 2, event: 1, manual: 1, history: 7 });
    expect(jobTabCounts([], 0)).toEqual({ schedule: 0, event: 0, manual: 0, history: 0 });
  });
});
