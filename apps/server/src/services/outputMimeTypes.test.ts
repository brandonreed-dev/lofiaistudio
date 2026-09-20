import { describe, expect, it } from 'vitest';
import {
  MODEL_3D_EXTENSIONS,
  isModel3DExtension,
  modelContentTypeFor,
} from './outputMimeTypes.js';

/**
 * This table is the contract shared by the Storage panel's file filter, the
 * static `/files/*` mounts, and the 3D output archiver. A regression here
 * silently breaks GLB previews (`application/octet-stream` is not renderable
 * by `@google/model-viewer`), so each consumer's expectation is pinned.
 */
describe('3D output MIME types', () => {
  it('classifies every supported mesh extension as a 3D asset', () => {
    for (const ext of MODEL_3D_EXTENSIONS) {
      expect(isModel3DExtension(`model${ext}`)).toBe(true);
    }
  });

  it('is case-insensitive, matching ComfyUI save nodes that emit .GLB', () => {
    expect(isModel3DExtension('MESH.GLB')).toBe(true);
    expect(isModel3DExtension('Mesh.Gltf')).toBe(true);
  });

  it('accepts a bare extension as well as a filename', () => {
    // The Storage route categoriser passes `extname(entry)` (e.g. '.glb'),
    // while the archiver passes full filenames — both must match.
    expect(isModel3DExtension('.glb')).toBe(true);
    expect(isModel3DExtension('.GLB')).toBe(true);
    expect(isModel3DExtension('.png')).toBe(false);
  });

  it('does not claim non-3D outputs', () => {
    expect(isModel3DExtension('preview.png')).toBe(false);
    expect(isModel3DExtension('clip.mp4')).toBe(false);
    expect(isModel3DExtension('workflow.json')).toBe(false);
    // No extension at all — must not crash or match.
    expect(isModel3DExtension('mesh')).toBe(false);
  });

  it('serves GLB as model/gltf-binary so model-viewer will render it', () => {
    expect(modelContentTypeFor('C:/outputs/3d/ComfyUI_00007_.glb')).toBe('model/gltf-binary');
  });

  it('serves gltf and usdz with their registered types', () => {
    expect(modelContentTypeFor('scene.gltf')).toBe('model/gltf+json');
    expect(modelContentTypeFor('object.usdz')).toBe('model/vnd.usdz+zip');
  });

  it('returns null for formats with no registered type, leaving Express defaults intact', () => {
    // .fbx/.splat are valid 3D assets but have no IANA type worth asserting.
    expect(modelContentTypeFor('rig.fbx')).toBeNull();
    expect(modelContentTypeFor('splat.splat')).toBeNull();
    expect(modelContentTypeFor('image.png')).toBeNull();
  });
});
