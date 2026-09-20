import { describe, expect, it } from 'vitest';
import { getMimeCategory } from './storage.js';

/**
 * `getMimeCategory` drives the Storage panel's filter chips and preview
 * branch. The `model3d` case is what enables 3D previews, so it is pinned
 * here alongside the categories that were already in use.
 */
describe('getMimeCategory', () => {
  it('routes mesh formats to the model3d category', () => {
    for (const ext of ['.glb', '.gltf', '.obj', '.ply', '.stl', '.fbx', '.usdz', '.splat']) {
      expect(getMimeCategory(ext)).toBe('model3d');
    }
  });

  it('classifies 3D assets case-insensitively', () => {
    expect(getMimeCategory('.GLB')).toBe('model3d');
  });

  it('keeps the pre-existing categories intact', () => {
    expect(getMimeCategory('.png')).toBe('image');
    expect(getMimeCategory('.mp4')).toBe('video');
    expect(getMimeCategory('.wav')).toBe('audio');
    expect(getMimeCategory('.json')).toBe('json');
    expect(getMimeCategory('.md')).toBe('text');
  });

  it('falls back to other for unrecognised extensions', () => {
    expect(getMimeCategory('.bin')).toBe('other');
    expect(getMimeCategory('')).toBe('other');
  });
});
