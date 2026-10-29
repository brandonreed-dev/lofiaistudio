import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowNodeType, WorkflowRun } from '@lofiaistudio/shared';
import type { Edge, Node } from '@xyflow/react';
import {
  executionLogFromRun,
  formatDuration,
  isFlowDirty,
  lastRunByWorkflow,
  nodeOutput,
  nodeSkipReason,
  nodeStatusesFromRun,
  runDurationMs,
  runStatusLabel,
  stableStringify,
  workflowSummary,
} from './workflowEditorHelpers';
import {
  NODE_CATEGORY_META,
  NODE_CATEGORY_ORDER,
  NODE_TYPE_META,
  PALETTE_ENTRIES,
  filterPaletteEntries,
  groupPaletteEntries,
  isWorkflowNodeType,
  nodeCategory,
  nodeColor,
  nodeTypeLabel,
} from './nodeCatalog';

function makeRun(overrides: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id: 'run-1',
    workflowId: 'wf-1',
    workflowName: 'Runtime Health Check',
    status: 'completed',
    trigger: 'manual',
    startedAt: '2026-01-01T10:00:00.000Z',
    completedAt: '2026-01-01T10:00:01.800Z',
    output: {},
    ...overrides,
  };
}

function makeWorkflow(overrides: Partial<Workflow> = {}): Workflow {
  return {
    id: 'wf-1',
    name: 'Runtime Health Check',
    description: '',
    project: 'General',
    category: 'General',
    enabled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    nodes: [
      { id: 'n1', type: 'trigger.manual', label: 'Manual trigger', x: 40, y: 150, config: {} },
      { id: 'n2', type: 'skill', label: 'Check Ollama health', x: 300, y: 150, config: { skillId: 's1' } },
    ],
    edges: [{ id: 'e1', from: 'n1', to: 'n2' }],
    ...overrides,
  };
}

function flowNode(id: string, type: string, label: string, x: number, y: number, config: unknown = {}): Node {
  return { id, type: 'workflowNode', position: { x, y }, data: { label, nodeType: type, config } };
}

const nodeLabels = [
  { id: 'n1', label: 'Manual trigger', type: 'trigger.manual' },
  { id: 'n2', label: 'Check Ollama health', type: 'skill' },
];

describe('nodeCatalog', () => {
  it('covers every declared node type with a category in the palette order', () => {
    for (const [type, meta] of Object.entries(NODE_TYPE_META)) {
      expect(isWorkflowNodeType(type), `${type} should be a WorkflowNodeType`).toBe(true);
      expect(NODE_CATEGORY_ORDER).toContain(meta.category);
      expect(meta.label.length).toBeGreaterThan(0);
    }
  });

  it('falls back to utility for an unknown type', () => {
    expect(nodeCategory('made.up')).toBe('utility');
    expect(nodeColor('made.up')).toBe(NODE_CATEGORY_META.utility.color);
    expect(nodeTypeLabel('made.up')).toBe('made.up');
    expect(isWorkflowNodeType('made.up')).toBe(false);
  });

  it('reads a known type’s label and category colour', () => {
    expect(nodeCategory('agent.ref')).toBe('agent');
    expect(nodeTypeLabel('agent.ref')).toBe('Agent');
    expect(nodeColor('logic.branch')).toBe(NODE_CATEGORY_META.logic.color);
  });

  it('derives the palette entries from the type table (no second list to drift)', () => {
    expect(PALETTE_ENTRIES).toHaveLength(Object.keys(NODE_TYPE_META).length);
    expect(PALETTE_ENTRIES.map((entry) => entry.type)).toContain('agent.ref');
    for (const entry of PALETTE_ENTRIES) {
      const type = entry.type as WorkflowNodeType;
      expect(entry.label).toBe(NODE_TYPE_META[type].label);
      expect(entry.category).toBe(NODE_TYPE_META[type].category);
    }
  });

  it('filters by label or type, case-insensitively, and passes everything through on an empty query', () => {
    expect(filterPaletteEntries(PALETTE_ENTRIES, '')).toHaveLength(PALETTE_ENTRIES.length);
    expect(filterPaletteEntries(PALETTE_ENTRIES, '   ')).toHaveLength(PALETTE_ENTRIES.length);
    expect(filterPaletteEntries(PALETTE_ENTRIES, 'HTTP')).toEqual([
      { type: 'utility.http', label: 'HTTP request', category: 'utility' },
    ]);
    expect(filterPaletteEntries(PALETTE_ENTRIES, 'model.').map((entry) => entry.type)).toEqual([
      'model.text',
      'model.image',
      'model.video',
      'model.audio.tts',
      'model.audio.stt',
    ]);
    expect(filterPaletteEntries(PALETTE_ENTRIES, 'nothing-matches')).toEqual([]);
  });

  it('groups entries in palette order and drops empty categories', () => {
    const groups = groupPaletteEntries(filterPaletteEntries(PALETTE_ENTRIES, 'agent'));
    expect(groups).toHaveLength(1);
    expect(groups[0].category).toBe('agent');
    expect(groups[0].label).toBe(NODE_CATEGORY_META.agent.label);
    expect(groups[0].items.map((item) => item.type)).toEqual(['agent.ref']);
  });
});

describe('run derivations', () => {
  it('labels a completed run as success', () => {
    expect(runStatusLabel('completed')).toBe('success');
    expect(runStatusLabel('failed')).toBe('failed');
    expect(runStatusLabel('running')).toBe('running');
  });

  it('measures duration only for finished runs', () => {
    expect(runDurationMs(makeRun())).toBe(1800);
    expect(runDurationMs(makeRun({ completedAt: undefined, status: 'running' }))).toBeNull();
    expect(runDurationMs(makeRun({ startedAt: 'not-a-date' }))).toBeNull();
  });

  it('formats durations compactly', () => {
    expect(formatDuration(820)).toBe('820ms');
    expect(formatDuration(1800)).toBe('1.8s');
    expect(formatDuration(124_000)).toBe('2m 4s');
  });

  it('reads per-node status from the run output map', () => {
    const run = makeRun({
      output: {
        n1: { ok: true, models: 12 },
        n2: { skipped: true, reason: 'No text model available' },
      },
    });

    const statuses = nodeStatusesFromRun(run, ['n1', 'n2', 'n3']);
    expect(statuses.get('n1')).toBe('ok');
    expect(statuses.get('n2')).toBe('skipped');
    // No output recorded — the runner emits none for trigger/logic/utility nodes.
    expect(statuses.get('n3')).toBe('idle');
  });

  it('turns a missing output into an error only for a failed run', () => {
    const failed = makeRun({ status: 'failed', error: 'boom', output: { n1: { ok: true } } });
    expect(nodeStatusesFromRun(failed, ['n1', 'n2']).get('n2')).toBe('error');

    const running = makeRun({ status: 'running', completedAt: undefined, output: {} });
    expect(nodeStatusesFromRun(running, ['n1']).get('n1')).toBe('running');
  });

  it('exposes a node’s skip reason and output', () => {
    const run = makeRun({ output: { n1: { ok: true, text: 'hi' }, n2: { skipped: true, reason: 'why' } } });
    expect(nodeOutput(run, 'n1')).toEqual({ ok: true, text: 'hi' });
    expect(nodeOutput(run, 'n3')).toBeNull();
    expect(nodeSkipReason(run, 'n2')).toBe('why');
    expect(nodeSkipReason(run, 'n1')).toBeNull();
  });

  it('writes an honest execution log from the run record', () => {
    const run = makeRun({
      output: { n2: { skipped: true, reason: 'No text model available' } },
      error: undefined,
    });

    const lines = executionLogFromRun(run, nodeLabels);
    expect(lines[0]).toContain('Runtime Health Check');
    expect(lines[0]).toContain('manual');
    expect(lines[1]).toBe('  · Manual trigger — no output recorded');
    expect(lines[2]).toBe('  ⚠ Check Ollama health — skipped: No text model available');
    expect(lines[3]).toBe('■ completed in 1.8s');
  });

  it('logs a failure with the run error and the nodes that did not complete', () => {
    const run = makeRun({ status: 'failed', error: 'Model not found', output: {} });
    const lines = executionLogFromRun(run, nodeLabels);
    expect(lines).toContain('  ✕ Manual trigger — did not complete');
    expect(lines).toContain('  ! Model not found');
    expect(lines.at(-2)).toBe('■ failed in 1.8s');
  });

  it('keeps only the newest run per workflow', () => {
    const older = makeRun({ id: 'old', workflowId: 'wf-1', startedAt: '2026-01-01T09:00:00.000Z' });
    const newer = makeRun({ id: 'new', workflowId: 'wf-1', startedAt: '2026-01-02T09:00:00.000Z' });
    const other = makeRun({ id: 'other', workflowId: 'wf-2', startedAt: '2026-01-01T08:00:00.000Z' });

    const latest = lastRunByWorkflow([older, other, newer]);
    expect(latest.get('wf-1')?.id).toBe('new');
    expect(latest.get('wf-2')?.id).toBe('other');
    expect(latest.size).toBe(2);
  });

  it('summarises a workflow', () => {
    expect(workflowSummary(makeWorkflow())).toEqual({ nodeCount: 2, edgeCount: 1 });
  });
});

describe('dirty tracking', () => {
  it('is key-order independent', () => {
    expect(stableStringify({ a: 1, b: { d: 2, c: 3 } })).toBe(stableStringify({ b: { c: 3, d: 2 }, a: 1 }));
    expect(stableStringify({ a: undefined, b: 1 })).toBe('{"b":1}');
    expect(stableStringify([1, 2])).toBe('[1,2]');
    expect(stableStringify(null)).toBe('null');
  });

  it('reports a clean canvas as not dirty', () => {
    const workflow = makeWorkflow();
    const nodes = [
      flowNode('n2', 'skill', 'Check Ollama health', 300, 150, { skillId: 's1' }),
      flowNode('n1', 'trigger.manual', 'Manual trigger', 40, 150),
    ];
    const edges: Edge[] = [{ id: 'e1', source: 'n1', target: 'n2', type: 'smoothstep' }];

    expect(isFlowDirty(workflow, nodes, edges)).toBe(false);
  });

  it('treats a changed branch arm label as an edit', () => {
    // The label decides which arm the runner follows, so a canvas that called itself clean after an
    // arm changed would leave Save disabled and the change unsaved.
    const workflow = makeWorkflow();
    const nodes = [
      flowNode('n1', 'trigger.manual', 'Manual trigger', 40, 150),
      flowNode('n2', 'skill', 'Check Ollama health', 300, 150, { skillId: 's1' }),
    ];

    expect(isFlowDirty(workflow, nodes, [{ id: 'e1', source: 'n1', target: 'n2', label: 'false' }] as Edge[])).toBe(
      true,
    );
    // The stored graph has no labels, so the same edge unlabelled is clean.
    expect(isFlowDirty(workflow, nodes, [{ id: 'e1', source: 'n1', target: 'n2' }] as Edge[])).toBe(false);
  });

  it('ignores sub-pixel drift but notices a real move', () => {
    const workflow = makeWorkflow();
    const edges: Edge[] = [{ id: 'e1', source: 'n1', target: 'n2' }];
    const nudged = [
      flowNode('n1', 'trigger.manual', 'Manual trigger', 40.4, 150),
      flowNode('n2', 'skill', 'Check Ollama health', 300, 150, { skillId: 's1' }),
    ];
    expect(isFlowDirty(workflow, nudged, edges)).toBe(false);

    const moved = [
      flowNode('n1', 'trigger.manual', 'Manual trigger', 120, 150),
      flowNode('n2', 'skill', 'Check Ollama health', 300, 150, { skillId: 's1' }),
    ];
    expect(isFlowDirty(workflow, moved, edges)).toBe(true);
  });

  it('notices a renamed node, an edited config and a removed edge', () => {
    const workflow = makeWorkflow();
    const edges: Edge[] = [{ id: 'e1', source: 'n1', target: 'n2' }];
    const renamed = [
      flowNode('n1', 'trigger.manual', 'Kickoff', 40, 150),
      flowNode('n2', 'skill', 'Check Ollama health', 300, 150, { skillId: 's1' }),
    ];
    expect(isFlowDirty(workflow, renamed, edges)).toBe(true);

    const reconfigured = [
      flowNode('n1', 'trigger.manual', 'Manual trigger', 40, 150),
      flowNode('n2', 'skill', 'Check Ollama health', 300, 150, { skillId: 's2' }),
    ];
    expect(isFlowDirty(workflow, reconfigured, edges)).toBe(true);

    const clean = [
      flowNode('n1', 'trigger.manual', 'Manual trigger', 40, 150),
      flowNode('n2', 'skill', 'Check Ollama health', 300, 150, { skillId: 's1' }),
    ];
    expect(isFlowDirty(workflow, clean, [])).toBe(true);
  });
});
