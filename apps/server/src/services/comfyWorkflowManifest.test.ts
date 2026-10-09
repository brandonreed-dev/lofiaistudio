import { describe, expect, it } from 'vitest';
import type { Workflow } from '@lofiaistudio/shared';
import { buildComfyWorkflow, comfyNodeType } from './comfyWorkflowManifest.js';

/**
 * ComfyUI manifest builder.
 *
 * This is the logic the deleted `routes/api/workflowComfyUI.ts` kept inline, where it
 * had no coverage at all — and where it emitted `inputs` as an array of
 * `{ name, value }` instead of the object ComfyUI's `/prompt` format expects.
 */
function workflow(
  nodes: Array<{ id: string; type: string; config?: Record<string, unknown> }>,
): Workflow {
  return {
    id: 'wf-1',
    name: 'Image',
    description: 'A graph',
    enabled: true,
    nodes,
    edges: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  } as unknown as Workflow;
}

describe('comfyNodeType', () => {
  it('strips the Studio namespaces ComfyUI knows nothing about', () => {
    expect(comfyNodeType('model.KSampler')).toBe('KSampler');
    expect(comfyNodeType('output.SaveImage')).toBe('SaveImage');
    expect(comfyNodeType('logic.If')).toBe('If');
    expect(comfyNodeType('KSampler')).toBe('KSampler');
  });
});

describe('buildComfyWorkflow', () => {
  it('emits API-format nodes with object inputs', () => {
    const { comfyWorkflow } = buildComfyWorkflow(
      workflow([{ id: 'n1', type: 'model.KSampler', config: { steps: 20, cfg: 7.5, seed: 42 } }]),
    );

    expect(comfyWorkflow.n1).toEqual({
      class_type: 'KSampler',
      inputs: { steps: 20, cfg: 7.5, seed: 42 },
    });
  });

  it('describes numeric, select and boolean inputs', () => {
    const { parameterManifest } = buildComfyWorkflow(
      workflow([
        { id: 'n1', type: 'model.KSampler', config: { steps: 30, sampler_name: 'euler_a' } },
        { id: 'n2', type: 'model.ImageScaleBy', config: { crop: true } },
      ]),
    );

    expect(parameterManifest.find((entry) => entry.inputName === 'steps')).toMatchObject({
      inputType: 'number',
      default: 30,
      min: 1,
      max: 150,
    });

    const sampler = parameterManifest.find((entry) => entry.inputName === 'sampler_name');
    expect(sampler).toMatchObject({ inputType: 'select', default: 'euler_a' });
    expect(sampler?.options).toContain('dpmpp_2m');

    expect(parameterManifest.find((entry) => entry.inputName === 'crop')).toMatchObject({
      inputType: 'boolean',
      default: true,
    });
  });

  it('offers the range minimum when a numeric input is unset', () => {
    const { parameterManifest } = buildComfyWorkflow(
      workflow([{ id: 'n1', type: 'model.KSampler', config: {} }]),
    );

    expect(parameterManifest.find((entry) => entry.inputName === 'denoise')).toMatchObject({
      inputType: 'number',
      default: 0,
      min: 0,
      max: 1,
    });
  });

  it('ignores nodes with no tunable inputs, and tolerates a missing config', () => {
    const { comfyWorkflow, parameterManifest } = buildComfyWorkflow(
      workflow([{ id: 'n1', type: 'output.SaveImage' }]),
    );

    expect(parameterManifest).toEqual([]);
    expect(comfyWorkflow.n1).toEqual({ class_type: 'SaveImage', inputs: {} });
  });
});
