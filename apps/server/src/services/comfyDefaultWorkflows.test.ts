import { describe, expect, it } from 'vitest';
import { DEFAULT_COMFY_WORKFLOWS } from './comfyDefaultWorkflows.js';

/**
 * The bundled ComfyUI graphs.
 *
 * These are the defaults a fresh install writes into its workflow library, and they are the only
 * place a user meets the 3D/video providers without authoring a graph. Two things can go wrong
 * silently: a graph that lost the node the runner injects into (so a run produces a still, or
 * nothing), and a node with no `class_type` (so ComfyUI rejects the whole prompt).
 *
 * The suite pins the *shape* — every node addressable and classed, and the terminal node each
 * modality needs — rather than the literal JSON, because the graphs are expected to be edited.
 */
/** Every class_type in a graph. */
function classTypes(workflow: Record<string, { class_type?: string }>): string[] {
  return Object.values(workflow).map((node) => node.class_type ?? '');
}

describe('DEFAULT_COMFY_WORKFLOWS', () => {
  it('ships the three documented graphs, in order', () => {
    expect(DEFAULT_COMFY_WORKFLOWS.map((entry) => entry.name)).toEqual([
      '3d_hunyuans3d',
      'image_sdxl_base',
      'video_wan22_ti2v',
    ]);
  });

  it('gives every node a class_type and an inputs object', () => {
    // ComfyUI rejects a prompt containing a node without both, and the failure names a node id
    // nobody can map back to a graph.
    for (const { name, workflow } of DEFAULT_COMFY_WORKFLOWS) {
      const entries = Object.entries(workflow);
      expect(entries.length, name).toBeGreaterThan(2);
      for (const [id, node] of entries) {
        expect(typeof node.class_type, `${name}/${id}`).toBe('string');
        expect(node.class_type, `${name}/${id}`).not.toBe('');
        expect(typeof node.inputs, `${name}/${id}`).toBe('object');
      }
    }
  });

  it('keeps the terminal node each modality needs', () => {
    const byName = new Map(DEFAULT_COMFY_WORKFLOWS.map((entry) => [entry.name, classTypes(entry.workflow)]));

    // The 3D graph must still mesh and save a GLB; the image graph must save an image; the video
    // graph must assemble frames and save a video.
    expect(byName.get('3d_hunyuans3d')).toEqual(expect.arrayContaining(['VoxelToMesh', 'SaveGLB']));
    expect(byName.get('image_sdxl_base')).toEqual(expect.arrayContaining(['CheckpointLoaderSimple', 'SaveImage']));
    expect(byName.get('video_wan22_ti2v')).toEqual(
      expect.arrayContaining(['Wan22ImageToVideoLatent', 'CreateVideo', 'SaveVideo']),
    );
  });

  it('keeps the injection points the text-to-image and text-to-video runners use', () => {
    // These are looked up by `class_type` at run time; losing one silently drops a parameter (a
    // seed, a size) instead of failing. The 3D graph is exempt: it conditions on an image, so it
    // has no CLIPTextEncode of its own and decodes through VAEDecodeHunyuan3D.
    const byName = new Map(DEFAULT_COMFY_WORKFLOWS.map((entry) => [entry.name, classTypes(entry.workflow)]));

    for (const name of ['image_sdxl_base', 'video_wan22_ti2v']) {
      expect(byName.get(name), name).toEqual(expect.arrayContaining(['KSampler', 'CLIPTextEncode', 'VAEDecode']));
    }
    expect(byName.get('3d_hunyuans3d')).toEqual(expect.arrayContaining(['KSampler']));
  });
});
