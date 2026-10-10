import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ComfyWorkflowLibrary,
  applyWorkflowOverrides,
  detectWorkflowFormat,
  uiToApi,
  type ComfyApiWorkflow,
} from './comfyWorkflowLibrary.js';

describe('ComfyWorkflowLibrary', () => {
  let studioDir: string;
  let comfyDir: string;
  const tempDirs: string[] = [];

  beforeEach(() => {
    studioDir = mkdtempSync(join(tmpdir(), 'comfy-wf-studio-'));
    comfyDir = mkdtempSync(join(tmpdir(), 'comfy-wf-user-'));
    tempDirs.push(studioDir, comfyDir);
  });

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup.
      }
    }
  });

  const API_WORKFLOW: ComfyApiWorkflow = {
    '1': { class_type: 'ImageOnlyCheckpointLoader', inputs: { ckpt_name: 'hunyuan_3d_v2.1.safetensors' } },
    '2': { class_type: 'LoadImage', inputs: { image: 'seed.png' } },
    '7': {
      class_type: 'KSampler',
      inputs: {
        seed: 1,
        steps: 30,
        cfg: 5,
        sampler_name: 'euler',
        scheduler: 'normal',
        denoise: 1,
        model: ['3', 0],
        positive: ['6', 0],
        negative: ['6', 1],
        latent_image: ['4', 0],
      },
    },
    '10': { class_type: 'SaveGLB', inputs: { filename_prefix: 'mesh/ComfyUI', image: '', mesh: ['9', 0] } },
  };

  it('seeds the bundled Hunyuan3D workflow into the Studio dir on first list', () => {
    const library = new ComfyWorkflowLibrary({ studioDir, comfyWorkflowsDir: comfyDir });
    const workflows = library.listWorkflows();

    expect(workflows.some((w) => w.name === '3d_hunyuans3d' && w.source === 'studio')).toBe(true);
    expect(readFileSync(join(studioDir, '3d_hunyuans3d.json'), 'utf-8')).toContain('ImageOnlyCheckpointLoader');
  });

  it('seeds the bundled SDXL image workflow into the Studio dir on first list', () => {
    const library = new ComfyWorkflowLibrary({ studioDir, comfyWorkflowsDir: comfyDir });
    const workflows = library.listWorkflows();

    expect(workflows.some((w) => w.name === 'image_sdxl_base' && w.source === 'studio')).toBe(true);
    expect(readFileSync(join(studioDir, 'image_sdxl_base.json'), 'utf-8')).toContain('EmptyLatentImage');
  });

  it('seeds the bundled Wan 2.2 video workflow into the Studio dir on first list', () => {
    const library = new ComfyWorkflowLibrary({ studioDir, comfyWorkflowsDir: comfyDir });
    const workflows = library.listWorkflows();

    expect(workflows.some((w) => w.name === 'video_wan22_ti2v' && w.source === 'studio')).toBe(true);
    const seeded = readFileSync(join(studioDir, 'video_wan22_ti2v.json'), 'utf-8');
    expect(seeded).toContain('Wan22ImageToVideoLatent');
    expect(seeded).toContain('SaveVideo');
  });

  it('lists ComfyUI-native workflows and skips unparsable files', () => {
    mkdirSync(comfyDir, { recursive: true });
    writeFileSync(join(comfyDir, 'my_workflow.json'), JSON.stringify(API_WORKFLOW));
    writeFileSync(join(comfyDir, 'broken.json'), '{not json');
    const library = new ComfyWorkflowLibrary({ studioDir, comfyWorkflowsDir: comfyDir });

    const listed = library.listWorkflows().filter((w) => w.source === 'comfyui');
    expect(listed.map((w) => w.id)).toEqual(['comfyui/my_workflow']);
    expect(listed[0].format).toBe('api');
    expect(listed[0].nodeCount).toBe(4);
  });

  it('hides ComfyUI-native duplicates of Studio workflows', () => {
    mkdirSync(comfyDir, { recursive: true });
    writeFileSync(join(comfyDir, '3d_hunyuans3d.json'), JSON.stringify(API_WORKFLOW));
    const library = new ComfyWorkflowLibrary({ studioDir, comfyWorkflowsDir: comfyDir });

    const matches = library.listWorkflows().filter((w) => w.name === '3d_hunyuans3d');
    expect(matches).toHaveLength(1);
    expect(matches[0].source).toBe('studio');
  });

  it('reads an API-format workflow by id', () => {
    const library = new ComfyWorkflowLibrary({ studioDir, comfyWorkflowsDir: comfyDir });
    const loaded = library.readWorkflow('studio/3d_hunyuans3d');
    expect(loaded['1'].class_type).toBe('ImageOnlyCheckpointLoader');
  });

  it('throws a helpful error for missing workflow ids', () => {
    const library = new ComfyWorkflowLibrary({ studioDir, comfyWorkflowsDir: comfyDir });
    expect(() => library.readWorkflow('studio/nope')).toThrow(/not found/);
  });

  it('imports API-format workflows into the Studio dir and deletes them', () => {
    const library = new ComfyWorkflowLibrary({ studioDir, comfyWorkflowsDir: comfyDir });
    const imported = library.importWorkflow('My Mesh Graph', API_WORKFLOW);

    expect(imported.id).toBe('studio/My Mesh Graph');
    expect(library.readWorkflow('studio/My Mesh Graph')['10'].class_type).toBe('SaveGLB');

    expect(library.deleteWorkflow('studio/My Mesh Graph')).toBe(true);
    expect(library.listWorkflows().some((w) => w.id === 'studio/My Mesh Graph')).toBe(false);
  });

  it('refuses to delete ComfyUI-native workflows; traversal ids never resolve', () => {
    const library = new ComfyWorkflowLibrary({ studioDir, comfyWorkflowsDir: comfyDir });
    expect(() => library.deleteWorkflow('comfyui/my_workflow')).toThrow(/Studio-managed/);
    // The listing lookup rejects unknown ids before the path guard runs, so a
    // traversal id can never resolve to a file outside the source directory.
    expect(() => library.readWorkflow('studio/../../secrets')).toThrow(/not found/);
    expect(() => library.deleteWorkflow('studio/../../secrets')).toThrow(/Invalid workflow id/);
  });
});

describe('workflow format detection & conversion', () => {
  it('detects API, UI, and unknown formats', () => {
    expect(detectWorkflowFormat({ '1': { class_type: 'KSampler', inputs: {} } })).toBe('api');
    expect(detectWorkflowFormat({ nodes: [{ id: 1, type: 'KSampler' }], links: [] })).toBe('ui');
    expect(detectWorkflowFormat({ hello: 'world' })).toBe('unknown');
    expect(detectWorkflowFormat([1, 2, 3])).toBe('unknown');
  });

  it('converts a UI-format graph into an API workflow (links + widget values)', () => {
    // Minimal UI graph: CheckpointLoader(1) → KSampler(2) → SaveImage(3)
    const ui = {
      nodes: [
        {
          id: 1,
          type: 'CheckpointLoaderSimple',
          widgets_values: ['model.safetensors'],
          inputs: [{ name: 'ckpt_name', link: null, value: 'model.safetensors' }],
        },
        {
          id: 2,
          type: 'KSampler',
          widgets_values: [42, 20, 7, 'euler', 'normal', 1],
          inputs: [
            { name: 'seed', link: null, value: 42 },
            { name: 'steps', link: null, value: 20 },
            { name: 'cfg', link: null, value: 7 },
            { name: 'sampler_name', link: null, value: 'euler' },
            { name: 'scheduler', link: null, value: 'normal' },
            { name: 'denoise', link: null, value: 1 },
            { name: 'model', link: 1 },
            { name: 'positive', link: 2 },
            { name: 'negative', link: 3 },
            { name: 'latent_image', link: 4 },
          ],
        },
        {
          id: 3,
          type: 'SaveImage',
          widgets_values: ['ComfyUI'],
          inputs: [
            { name: 'filename_prefix', link: null, value: 'ComfyUI' },
            { name: 'images', link: 5 },
          ],
        },
      ],
      links: [
        [1, 1, 0, 2, 0, 'MODEL'],
        [2, 5, 0, 2, 1, 'CONDITIONING'],
        [3, 6, 0, 2, 2, 'CONDITIONING'],
        [4, 7, 0, 2, 3, 'LATENT'],
        [5, 2, 0, 3, 1, 'IMAGE'],
      ],
    };
    const api = uiToApi(ui as never);

    expect(api['2'].class_type).toBe('KSampler');
    expect(api['2'].inputs.model).toEqual(['1', 0]);
    expect(api['2'].inputs.seed).toBe(42);
    expect(api['3'].inputs.images).toEqual(['2', 0]);
    expect(api['1'].inputs.ckpt_name).toBe('model.safetensors');

    // UI-helper nodes (Reroute/Note) have no API representation.
    const withReroute = uiToApi({
      ...ui,
      nodes: [...ui.nodes, { id: 99, type: 'Reroute', inputs: [], widgets_values: [] }],
    } as never);
    expect(Object.keys(withReroute)).not.toContain('99');
  });
});

describe('applyWorkflowOverrides', () => {
  const HUNYUAN: ComfyApiWorkflow = {
    '1': { class_type: 'ImageOnlyCheckpointLoader', inputs: { ckpt_name: 'hunyuan_3d_v2.1.safetensors' } },
    '2': { class_type: 'LoadImage', inputs: { image: 'old.png' } },
    '4': { class_type: 'EmptyLatentHunyuan3Dv2', inputs: { resolution: 4096, batch_size: 1 } },
    '7': {
      class_type: 'KSampler',
      inputs: { seed: 1, steps: 30, cfg: 5, sampler_name: 'euler', scheduler: 'normal', denoise: 1, model: ['3', 0] },
    },
    '8': { class_type: 'VAEDecodeHunyuan3D', inputs: { num_chunks: 8000, octree_resolution: 256, samples: ['7', 0] } },
    '9': { class_type: 'VoxelToMesh', inputs: { algorithm: 'surface net', threshold: 0.6, voxel: ['8', 0] } },
  };

  it('injects checkpoint, image, sampler, and 3D values by class_type', () => {
    const result = applyWorkflowOverrides(structuredClone(HUNYUAN), {
      checkpoint: 'hunyuan_3d_v2_fp16.safetensors',
      imageFilename: 'uploaded_ref.png',
      seed: 1234,
      steps: 20,
      cfgScale: 4.5,
      octreeResolution: 320,
    });

    expect(result['1'].inputs.ckpt_name).toBe('hunyuan_3d_v2_fp16.safetensors');
    expect(result['2'].inputs.image).toBe('uploaded_ref.png');
    expect(result['7'].inputs.seed).toBe(1234);
    expect(result['7'].inputs.steps).toBe(20);
    expect(result['7'].inputs.cfg).toBe(4.5);
    // Mesh density lands on the voxel decoder, not the latent resolution.
    expect(result['8'].inputs.octree_resolution).toBe(320);
    // `EmptyLatentHunyuan3Dv2.resolution` is the diffusion latent size (4096
    // in Hunyuan's official workflow), not mesh density — overwriting it with
    // the octree value would wreck output quality, so it must stay untouched.
    expect(result['4'].inputs.resolution).toBe(4096);
    // Untouched fields survive.
    expect(result['7'].inputs.sampler_name).toBe('euler');
    expect(result['8'].inputs.num_chunks).toBe(8000);
  });

  it('routes prompt to the first CLIPTextEncode and negative to the second', () => {
    const workflow: ComfyApiWorkflow = {
      '3': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['2', 0] } },
      '4': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['2', 0] } },
    };
    const result = applyWorkflowOverrides(workflow, {
      prompt: 'a chair',
      negativePrompt: 'ugly',
    });
    expect(result['3'].inputs.text).toBe('a chair');
    expect(result['4'].inputs.text).toBe('ugly');
  });

  it('leaves unknown custom nodes untouched', () => {
    const workflow: ComfyApiWorkflow = {
      '42': { class_type: 'MyCustomNode', inputs: { mystery: 'keep' } },
    };
    const result = applyWorkflowOverrides(workflow, { seed: 5, steps: 10 });
    expect(result['42'].inputs).toEqual({ mystery: 'keep' });
  });

  it('injects latent size, denoise, and sampler/scheduler into image graphs', () => {
    const workflow: ComfyApiWorkflow = {
      '4': {
        class_type: 'KSampler',
        inputs: {
          seed: 1,
          steps: 20,
          cfg: 7.5,
          sampler_name: 'euler',
          scheduler: 'normal',
          denoise: 1.0,
          model: ['1', 0],
        },
      },
      '5': { class_type: 'EmptyLatentImage', inputs: { width: 512, height: 512, batch_size: 1 } },
      '6': { class_type: 'VAEEncode', inputs: { pixels: ['4', 0] } },
    };
    const result = applyWorkflowOverrides(workflow, {
      seed: 99,
      steps: 28,
      cfgScale: 8,
      sampler: 'dpmpp_2m',
      scheduler: 'karras',
      width: 1024,
      height: 768,
      batchSize: 2,
      denoise: 0.6,
    });

    expect(result['4'].inputs.seed).toBe(99);
    expect(result['4'].inputs.steps).toBe(28);
    expect(result['4'].inputs.cfg).toBe(8);
    expect(result['4'].inputs.sampler_name).toBe('dpmpp_2m');
    expect(result['4'].inputs.scheduler).toBe('karras');
    expect(result['4'].inputs.denoise).toBe(0.6);
    expect(result['5'].inputs.width).toBe(1024);
    expect(result['5'].inputs.height).toBe(768);
    expect(result['5'].inputs.batch_size).toBe(2);
    // `VAEEncode` has no `strength` input here, so nothing is injected.
    expect(result['6'].inputs).toEqual({ pixels: ['4', 0] });
  });

  it('passes denoise through to VAEEncode.strength when the node declares it', () => {
    const workflow: ComfyApiWorkflow = {
      '6': { class_type: 'VAEEncode', inputs: { pixels: ['4', 0], strength: 1.0 } },
    };
    const result = applyWorkflowOverrides(workflow, { denoise: 0.55 });
    expect(result['6'].inputs.strength).toBe(0.55);
  });

  it('injects frames, size, fps, and Wan dependencies into video graphs', () => {
    const workflow: ComfyApiWorkflow = {
      '37': { class_type: 'UNETLoader', inputs: { unet_name: 'old.safetensors', weight_dtype: 'default' } },
      '38': { class_type: 'CLIPLoader', inputs: { clip_name: 'old_clip.safetensors', type: 'wan', device: 'default' } },
      '39': { class_type: 'VAELoader', inputs: { vae_name: 'old_vae.safetensors' } },
      '48': { class_type: 'ModelSamplingSD3', inputs: { shift: 8, model: ['37', 0] } },
      '55': {
        class_type: 'Wan22ImageToVideoLatent',
        inputs: { width: 768, height: 512, length: 81, batch_size: 1, vae: ['39', 0] },
      },
      '57': { class_type: 'CreateVideo', inputs: { fps: 20, images: ['8', 0] } },
    };

    const result = applyWorkflowOverrides(workflow, {
      checkpoint: 'wan2.2_ti2v_5B_fp16.safetensors',
      clipName: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors',
      vaeName: 'wan_2.1_vae.safetensors',
      width: 1280,
      height: 704,
      frames: 121,
      fps: 24,
      shift: 5,
    });

    expect(result['37'].inputs.unet_name).toBe('wan2.2_ti2v_5B_fp16.safetensors');
    expect(result['38'].inputs.clip_name).toBe('umt5_xxl_fp8_e4m3fn_scaled.safetensors');
    expect(result['39'].inputs.vae_name).toBe('wan_2.1_vae.safetensors');
    expect(result['48'].inputs.shift).toBe(5);
    expect(result['55'].inputs.width).toBe(1280);
    expect(result['55'].inputs.height).toBe(704);
    expect(result['55'].inputs.length).toBe(121);
    expect(result['55'].inputs.batch_size).toBe(1);
    expect(result['57'].inputs.fps).toBe(24);
    // Linked latent inputs are left alone.
    expect(result['55'].inputs.vae).toEqual(['39', 0]);
  });

  it('supports VHS_VideoCombine frame_rate and leaves undeclared video inputs alone', () => {
    const workflow: ComfyApiWorkflow = {
      '11': { class_type: 'VHS_VideoCombine', inputs: { frame_rate: 8, images: ['8', 0] } },
      '55': { class_type: 'EmptyLatentVideo', inputs: { width: 512, height: 512, length: 25, batch_size: 1 } },
      '90': { class_type: 'WanImageToVideo', inputs: { positive: ['6', 0], negative: ['7', 0], vae: ['39', 0] } },
    };

    const result = applyWorkflowOverrides(workflow, { fps: 30, frames: 49, width: 832, height: 480 });

    expect(result['11'].inputs.frame_rate).toBe(30);
    expect(result['11'].inputs.images).toEqual(['8', 0]);
    expect(result['55'].inputs.length).toBe(49);
    expect(result['55'].inputs.width).toBe(832);
    // `WanImageToVideo` declares no width/height/length widgets here.
    expect(result['90'].inputs).toEqual({ positive: ['6', 0], negative: ['7', 0], vae: ['39', 0] });
  });
});
