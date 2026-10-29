import { describe, expect, it } from 'vitest';
import type { Workflow } from '@lofiaistudio/shared';
import {
  detectFormat,
  isOrchestrationWorkflow,
  generateId,
  generateToken,
  workflowCategory,
  comfySkillName,
  comfySkillId,
  extractComfyClassTypes,
  workflowToFlow,
  flowToWorkflow,
} from './workflowHelpers';

describe('workflowHelpers — format detection', () => {
  it('detects ComfyUI, n8n, and generic workflow JSON', () => {
    expect(detectFormat({ '1': { class_type: 'KSampler', inputs: {} } })).toBe('comfyui');
    expect(detectFormat({ nodes: [], connections: {} })).toBe('n8n');
    expect(detectFormat({ name: 'Native' })).toBe('generic');
  });

  it('returns generic for null/array/non-object input', () => {
    expect(detectFormat(null)).toBe('generic');
    expect(detectFormat([])).toBe('generic');
    expect(detectFormat('string')).toBe('generic');
  });
});

describe('workflowHelpers — type guard', () => {
  it('accepts valid orchestration workflow shapes', () => {
    expect(isOrchestrationWorkflow({ name: 'W', nodes: [], edges: [] })).toBe(true);
  });

  it('rejects shapes missing required keys', () => {
    expect(isOrchestrationWorkflow({ nodes: [], edges: [] })).toBe(false);
    expect(isOrchestrationWorkflow({ name: 'W', nodes: [] })).toBe(false);
    expect(isOrchestrationWorkflow(null)).toBe(false);
    expect(isOrchestrationWorkflow([])).toBe(false);
  });
});

describe('workflowHelpers — id generation', () => {
  it('generates unique v4-style ids', () => {
    const ids = new Set(Array.from({ length: 100 }, () => generateId()));
    expect(ids.size).toBe(100);
    expect(generateId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('generates a 32-char alphanumeric token', () => {
    const token = generateToken();
    expect(token).toHaveLength(32);
    expect(token).toMatch(/^[a-z0-9]+$/);
  });
});

describe('workflowHelpers — category normalization', () => {
  it('trims whitespace and falls back to default', () => {
    expect(workflowCategory({ category: '  Image  ' })).toBe('Image');
    expect(workflowCategory({})).toBe('General');
    expect(workflowCategory({ category: '' })).toBe('General');
  });
});

describe('workflowHelpers — ComfyUI helpers', () => {
  it('builds skill names and ids from class types', () => {
    expect(comfySkillName('KSampler')).toBe('comfyui.KSampler');
    expect(comfySkillId('KSampler')).toBe('skill-comfyui-ksampler');
    expect(comfySkillId('Empty Latent Video')).toBe('skill-comfyui-empty-latent-video');
  });

  it('extracts unique ComfyUI class types', () => {
    expect(extractComfyClassTypes({ a: { class_type: 'KSampler' }, b: { class_type: 'KSampler' }, c: {} })).toEqual([
      'KSampler',
    ]);
  });
});

describe('workflowHelpers — workflowToFlow / flowToWorkflow round-trip', () => {
  it('round-trips native workflow nodes and edges', () => {
    const workflow: Workflow = {
      id: 'wf',
      name: 'Test',
      description: '',
      project: 'General',
      category: 'General',
      enabled: true,
      createdAt: 'now',
      updatedAt: 'now',
      nodes: [{ id: 'n1', type: 'trigger.manual', label: 'Manual', x: 1.2, y: 2.8, config: { ok: true } }],
      edges: [{ id: 'e1', from: 'n1', to: 'n1' }],
    };

    const flow = workflowToFlow(workflow);
    expect(flow.nodes[0].data.nodeType).toBe('trigger.manual');
    expect(flow.edges[0].source).toBe('n1');

    expect(flowToWorkflow(workflow, flow.nodes, flow.edges)).toMatchObject({
      nodes: [{ id: 'n1', x: 1, y: 3, config: { ok: true } }],
      edges: [{ id: 'e1', from: 'n1', to: 'n1' }],
    });
  });

  it('carries a branch arm label both ways', () => {
    // The label is what the runner routes on, so losing it on save would silently flatten a branch
    // into "always follow this edge".
    const workflow: Workflow = {
      id: 'wf',
      name: 'Test',
      description: '',
      project: 'General',
      category: 'General',
      enabled: true,
      createdAt: 'now',
      updatedAt: 'now',
      nodes: [
        { id: 'b1', type: 'logic.branch', label: 'Choice', x: 0, y: 0, config: {} },
        { id: 'n1', type: 'output.note', label: 'Then', x: 1, y: 0, config: {} },
      ],
      edges: [{ id: 'e1', from: 'b1', to: 'n1', label: 'false' }],
    };

    const flow = workflowToFlow(workflow);
    expect(flow.edges[0].label).toBe('false');

    const saved = flowToWorkflow(workflow, flow.nodes, flow.edges);
    expect(saved.edges[0]).toEqual({ id: 'e1', from: 'b1', to: 'n1', label: 'false' });
  });

  it('leaves an unlabelled edge unlabelled rather than writing an empty string', () => {
    // `label: ''` would round-trip as a label the runner then compares against 'true'.
    const workflow: Workflow = {
      id: 'wf',
      name: 'Test',
      description: '',
      project: 'General',
      category: 'General',
      enabled: true,
      createdAt: 'now',
      updatedAt: 'now',
      nodes: [],
      edges: [],
    };
    const saved = flowToWorkflow(workflow, [], [{ id: 'e1', source: 'a', target: 'b', label: '' } as never]);

    expect(saved.edges[0]).toEqual({ id: 'e1', from: 'a', to: 'b' });
  });
});
