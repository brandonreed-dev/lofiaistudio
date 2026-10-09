import type { Workflow } from '@lofiaistudio/shared';
import type { ComfyApiWorkflow } from './comfyWorkflowLibrary.js';

/**
 * Turn a Studio workflow graph into what a ComfyUI-facing client needs: the
 * API-format graph to queue, plus a manifest of the inputs a user may tune.
 *
 * Extracted from the old `routes/api/workflowComfyUI.ts`, which built the same data
 * inline — and built `inputs` as an array of `{ name, value }`, where ComfyUI's
 * `/prompt` format expects an object (see `ComfyApiWorkflow`). That is fixed here.
 */

/** One tunable input, as the panel renders it. */
export interface ParameterManifestEntry {
  nodeId: string;
  nodeType: string;
  inputName: string;
  inputType: 'number' | 'string' | 'boolean' | 'select' | 'image';
  min?: number;
  max?: number;
  step?: number;
  default?: unknown;
  options?: string[];
}

/** Tunable inputs per ComfyUI node class. */
const NODE_INPUTS: Record<string, string[]> = {
  KSampler: ['seed', 'steps', 'cfg', 'sampler_name', 'scheduler', 'denoise'],
  KSamplerAdvanced: ['seed', 'steps', 'cfg', 'sampler_name', 'scheduler', 'denoise'],
  EmptyLatentImage: ['width', 'height', 'batch_size'],
  EmptySD3LatentImage: ['width', 'height', 'batch_size'],
  CLIPTextEncode: ['text'],
  CLIPTextEncodeSDXL: ['text', 'text_l', 'text_g'],
  LoraLoader: ['lora_name', 'strength'],
  VAELoader: ['vae_name'],
  CheckpointLoaderSimple: ['ckpt_name'],
  UNETLoader: ['unet_name'],
  ControlNetApply: ['strength'],
  ControlNetLoader: ['control_net'],
  UpscaleModelLoader: ['model_name'],
  ImageScaleBy: ['upscale_method', 'width', 'height', 'crop'],
};

/** Ranges offered for numeric inputs; anything absent is still numeric, just unbounded. */
const NUMERIC_RANGES: Record<string, { min?: number; max?: number; step?: number }> = {
  seed: { min: 0 },
  steps: { min: 1, max: 150 },
  cfg: { min: 0, max: 30, step: 0.5 },
  width: { min: 64, max: 4096, step: 64 },
  height: { min: 64, max: 4096, step: 64 },
  batch_size: { min: 1, max: 16 },
  strength: { min: 0, max: 2, step: 0.05 },
  denoise: { min: 0, max: 1, step: 0.05 },
};

/** Inputs the UI offers as a fixed choice. */
const SELECT_OPTIONS: Record<string, string[]> = {
  sampler_name: ['euler', 'euler_a', 'dpmpp_2m', 'dpmpp_2m_sde', 'ddim'],
  scheduler: ['normal', 'karras', 'exponential'],
};

/** Booleans among the tunable inputs. */
const BOOLEAN_INPUTS = new Set(['crop']);

/**
 * ComfyUI node class behind a Studio node type.
 *
 * Studio namespaces its node types (`model.`, `logic.`, `output.`, `trigger.`) so the
 * editor can group them; ComfyUI knows nothing about that.
 */
export function comfyNodeType(nodeType: string): string {
  return nodeType.replace(/^(model|logic|output|trigger)\./, '');
}

/** Describe one tunable input. */
function manifestEntry(
  nodeId: string,
  nodeType: string,
  inputName: string,
  value: unknown,
): ParameterManifestEntry {
  const selectOptions = SELECT_OPTIONS[inputName];
  if (selectOptions) {
    return {
      nodeId,
      nodeType,
      inputName,
      inputType: 'select',
      default: value ?? selectOptions[0],
      options: selectOptions,
    };
  }

  const range = NUMERIC_RANGES[inputName];
  if (range) {
    return {
      nodeId,
      nodeType,
      inputName,
      inputType: 'number',
      ...range,
      default: value ?? range.min ?? 0,
    };
  }

  if (BOOLEAN_INPUTS.has(inputName)) {
    return { nodeId, nodeType, inputName, inputType: 'boolean', default: value ?? false };
  }

  return { nodeId, nodeType, inputName, inputType: 'string', default: value };
}

/** API-format graph plus the tunable inputs, for one stored workflow. */
export function buildComfyWorkflow(workflow: Workflow): {
  comfyWorkflow: ComfyApiWorkflow;
  parameterManifest: ParameterManifestEntry[];
} {
  const comfyWorkflow: ComfyApiWorkflow = {};
  const parameterManifest: ParameterManifestEntry[] = [];

  for (const node of workflow.nodes) {
    const nodeType = comfyNodeType(node.type);
    const config = node.config ?? {};

    for (const inputName of NODE_INPUTS[nodeType] ?? []) {
      parameterManifest.push(manifestEntry(node.id, nodeType, inputName, config[inputName]));
    }

    comfyWorkflow[node.id] = {
      class_type: nodeType,
      inputs: { ...config },
    };
  }

  return { comfyWorkflow, parameterManifest };
}
