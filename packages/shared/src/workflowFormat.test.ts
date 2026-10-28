import { describe, expect, it } from 'vitest';
import {
  comfySkillId,
  comfySkillName,
  detectFormat,
  extractComfyClassTypes,
  isOrchestrationWorkflow,
  workflowCategory,
} from './workflowFormat.js';

/**
 * Format detection and the ComfyUI naming rules.
 *
 * Two callers share these: the Workflows editor (import) and the Code panel's "Import to
 * Workflows" button, which must not offer the action for JSON the importer would discard.
 * The negatives therefore matter as much as the positives — a false positive puts a button
 * on screen that ends in "read-only JSON imports are discarded".
 */
describe('detectFormat', () => {
  it('recognises a ComfyUI graph by its numeric node map', () => {
    const comfy = {
      '1': { class_type: 'KSampler', inputs: {} },
      '2': { class_type: 'VAEDecode', inputs: {} },
    };
    expect(detectFormat(comfy)).toBe('comfyui');
  });

  it('recognises an n8n export by its nodes + connections pair', () => {
    expect(detectFormat({ nodes: [], connections: {} })).toBe('n8n');
  });

  it('says generic for anything else', () => {
    expect(detectFormat(null)).toBe('generic');
    expect(detectFormat(undefined)).toBe('generic');
    expect(detectFormat('a string')).toBe('generic');
    expect(detectFormat([])).toBe('generic');
    expect(detectFormat({})).toBe('generic');
    // Numeric keys alone are not enough: a ComfyUI graph names a class on each node.
    expect(detectFormat({ '1': { inputs: {} } })).toBe('generic');
    // `nodes` without `connections` is a Studio workflow, not an n8n export.
    expect(detectFormat({ nodes: [] })).toBe('generic');
  });
});

describe('isOrchestrationWorkflow', () => {
  it('accepts a shape with a name, nodes and edges', () => {
    expect(isOrchestrationWorkflow({ name: 'Flow', nodes: [], edges: [] })).toBe(true);
  });

  it('refuses a partial or non-object payload', () => {
    expect(isOrchestrationWorkflow({ name: 'Flow', nodes: [] })).toBe(false);
    expect(isOrchestrationWorkflow({ nodes: [], edges: [] })).toBe(false);
    expect(isOrchestrationWorkflow({ name: 'Flow', nodes: {}, edges: [] })).toBe(false);
    expect(isOrchestrationWorkflow([])).toBe(false);
    expect(isOrchestrationWorkflow(null)).toBe(false);
  });
});

describe('workflowCategory', () => {
  it('uses the stored category, trimmed, and falls back to General', () => {
    expect(workflowCategory({ category: '  Image  ' })).toBe('Image');
    expect(workflowCategory({ category: '   ' })).toBe('General');
    expect(workflowCategory({})).toBe('General');
  });
});

describe('ComfyUI naming', () => {
  it('names a class the way the importer materialises it', () => {
    expect(comfySkillName('KSampler')).toBe('comfyui.KSampler');
    expect(comfySkillId('KSampler')).toBe('skill-comfyui-ksampler');
  });

  it('slugifies punctuation and keeps an empty class usable', () => {
    expect(comfySkillId('CheckpointLoaderSimple')).toBe('skill-comfyui-checkpointloadersimple');
    expect(comfySkillId('VAE Decode / Tiled')).toBe('skill-comfyui-vae-decode-tiled');
    expect(comfySkillId('   ')).toBe('skill-comfyui-node');
  });

  it('lists the distinct classes an import would reference', () => {
    const graph = {
      '1': { class_type: 'KSampler' },
      '2': { class_type: 'KSampler' },
      '3': { class_type: '  VAEDecode  ' },
      '4': { class_type: '   ' },
      '5': { inputs: {} },
      '6': 'not a node',
      '7': null,
    };
    expect(extractComfyClassTypes(graph)).toEqual(['KSampler', 'VAEDecode']);
  });
});
