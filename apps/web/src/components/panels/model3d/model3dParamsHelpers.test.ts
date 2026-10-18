import { describe, expect, it } from 'vitest';
import {
  describeModel,
  describeParams,
  FORMAT_OPTIONS,
  formatLabel,
  MESH_THRESHOLDS,
  OCTREE_RESOLUTIONS,
  randomSeed,
  TEXTURE_RESOLUTIONS,
  variationSeed,
} from './model3dParamsHelpers';

describe('formatLabel', () => {
  it('upper-cases the stored format and defaults to GLB', () => {
    expect(formatLabel('glb')).toBe('GLB');
    expect(formatLabel('stl')).toBe('STL');
    expect(formatLabel(undefined)).toBe('GLB');
  });
});

describe('option tables', () => {
  it('marks the defaults the shared params actually use', () => {
    expect(OCTREE_RESOLUTIONS.some((option) => option.value === 256 && option.label.includes('default'))).toBe(true);
    expect(MESH_THRESHOLDS.some((option) => option.value === 0.6 && option.label.includes('default'))).toBe(true);
    expect(TEXTURE_RESOLUTIONS).toContain(1024);
  });

  it('offers glb first, so the default format is the first option', () => {
    expect(FORMAT_OPTIONS[0].value).toBe('glb');
  });

  it('lists only formats the shared union accepts', () => {
    expect(FORMAT_OPTIONS.map((option) => option.value)).toEqual(['glb', 'obj', 'stl', 'ply', 'splat']);
  });
});

describe('seeds', () => {
  it('rolls a positive 32-bit seed', () => {
    for (let i = 0; i < 20; i += 1) {
      const seed = randomSeed();
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThan(2147483647);
    }
  });

  it('steps a known seed forward for a variation, and rolls one when absent', () => {
    expect(variationSeed(41)).toBe(42);
    expect(variationSeed(undefined)).toBeGreaterThanOrEqual(0);
  });
});

describe('describeParams', () => {
  it('lists only the settings that are set', () => {
    expect(describeParams({})).toBe('Default settings');
    expect(describeParams({ steps: 25, cfgScale: 7.5 })).toBe('25 steps · CFG 7.5');
  });

  it('includes the mesh and texture knobs', () => {
    expect(describeParams({ textureResolution: 1024, octreeResolution: 256, meshThreshold: 0.6 })).toBe(
      'texture 1024px · octree 256 · threshold 0.6',
    );
  });

  it('keeps a zero threshold rather than dropping it', () => {
    expect(describeParams({ meshThreshold: 0 })).toBe('threshold 0');
  });
});

describe('describeModel', () => {
  it('leads with the real format', () => {
    expect(describeModel({ params: { format: 'ply' } })).toBe('PLY');
  });

  it('adds the recorded steps and seed when the run had them', () => {
    expect(describeModel({ params: { format: 'glb', steps: 25 }, seed: 7 })).toBe('GLB · 25 steps · seed 7');
  });

  it('does not invent a seed for a model opened from Storage', () => {
    expect(describeModel({ params: { format: 'obj' } })).toBe('OBJ');
  });
});
