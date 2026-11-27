import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowRun } from '@lofiaistudio/shared';
import { workflowKpis, workflowRunTrend } from './workflowKpis';

const NOW = new Date('2026-06-08T12:00:00.000Z').getTime();

function workflow(id: string, enabled: boolean, nodes: number): Workflow {
  return {
    id,
    name: id,
    description: '',
    project: 'Internal',
    category: 'General',
    enabled,
    nodes: Array.from({ length: nodes }, (_, index) => ({
      id: `${id}-n${index}`,
      type: 'trigger.manual',
      label: 'Trigger',
      x: 0,
      y: 0,
      config: {},
    })),
    edges: [],
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
  };
}

function run(id: string, status: WorkflowRun['status'], startedAt: string, completedAt?: string): WorkflowRun {
  return {
    id,
    workflowId: 'w1',
    workflowName: 'w1',
    status,
    trigger: 'manual',
    startedAt,
    ...(completedAt ? { completedAt } : {}),
  };
}

describe('workflowKpis', () => {
  it('counts workflows, active workflows, runs and finished-run success', () => {
    const kpis = workflowKpis(
      [workflow('w1', true, 2), workflow('w2', false, 1)],
      [
        run('r1', 'completed', '2026-06-06T10:00:00.000Z', '2026-06-06T10:00:01.800Z'),
        run('r2', 'failed', '2026-06-07T10:00:00.000Z', '2026-06-07T10:00:01.200Z'),
        run('r3', 'running', '2026-06-08T10:00:00.000Z'),
      ],
      NOW,
    );

    expect(kpis.map((kpi) => [kpi.id, kpi.value])).toEqual([
      ['workflows', '2'],
      ['active', '1'],
      ['runs', '3'],
      ['success', '50%'],
      ['duration', '1.5s'],
    ]);
    expect(kpis.find((kpi) => kpi.id === 'workflows')?.detail).toContain('3 nodes');
    expect(kpis.find((kpi) => kpi.id === 'runs')?.trend).toHaveLength(7);
  });

  it('does not claim a success rate or duration when nothing finished', () => {
    const kpis = workflowKpis([workflow('w1', true, 0)], [run('r1', 'running', '2026-06-08T10:00:00.000Z')], NOW);

    expect(kpis.find((kpi) => kpi.id === 'success')?.value).toBe('—');
    expect(kpis.find((kpi) => kpi.id === 'duration')?.value).toBe('—');
  });

  it('puts each run in its local day, oldest first', () => {
    const trend = workflowRunTrend(
      [
        run('r1', 'completed', '2026-06-08T09:00:00.000Z'),
        run('r2', 'completed', '2026-06-08T11:00:00.000Z'),
        run('r3', 'completed', '2026-06-06T11:00:00.000Z'),
      ],
      NOW,
    );

    expect(trend).toHaveLength(7);
    expect(trend.at(-1)).toBe(2);
    expect(trend.at(-3)).toBe(1);
  });
});
