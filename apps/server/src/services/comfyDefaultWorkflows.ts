import type { ComfyApiWorkflow } from './comfyWorkflowLibrary.js';

/**
 * Bundled default ComfyUI workflows, written into the Studio-managed
 * workflows directory on first use.
 *
 * `3d_hunyuans3d` is the Hunyuan3D v2 image-to-3D graph:
 * ImageOnlyCheckpointLoader → CLIPVisionEncode → Hunyuan3Dv2Conditioning →
 * KSampler → VAEDecodeHunyuan3D → VoxelToMesh → SaveGLB. Generation params
 * (seed/steps/cfg/checkpoint/reference image) are injected into matching
 * nodes by `class_type` at run time.
 */
export const DEFAULT_COMFY_WORKFLOWS: Array<{ name: string; workflow: ComfyApiWorkflow }> = [
  {
    name: '3d_hunyuans3d',
    workflow: {
      '1': {
        class_type: 'ImageOnlyCheckpointLoader',
        inputs: { ckpt_name: 'hunyuan_3d_v2.1.safetensors' },
        _meta: { title: 'Load Checkpoint Image Only (img2vid model)' },
      },
      '2': {
        class_type: 'LoadImage',
        inputs: { image: 'ComfyUI_00003_.png' },
        _meta: { title: 'Load Image' },
      },
      '3': {
        class_type: 'ModelSamplingAuraFlow',
        inputs: { shift: 1, model: ['1', 0] },
        _meta: { title: 'ModelSamplingAuraFlow' },
      },
      '4': {
        class_type: 'EmptyLatentHunyuan3Dv2',
        inputs: { resolution: 4096, batch_size: 1 },
        _meta: { title: 'EmptyLatentHunyuan3Dv2' },
      },
      '6': {
        class_type: 'Hunyuan3Dv2Conditioning',
        inputs: { clip_vision_output: ['13', 0] },
        _meta: { title: 'Hunyuan3Dv2Conditioning' },
      },
      '7': {
        class_type: 'KSampler',
        inputs: {
          seed: 21474055458559,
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
        _meta: { title: 'KSampler' },
      },
      '8': {
        class_type: 'VAEDecodeHunyuan3D',
        inputs: {
          num_chunks: 8000,
          octree_resolution: 256,
          samples: ['7', 0],
          vae: ['1', 2],
        },
        _meta: { title: 'VAEDecodeHunyuan3D' },
      },
      '9': {
        class_type: 'VoxelToMesh',
        inputs: { algorithm: 'surface net', threshold: 0.6, voxel: ['8', 0] },
        _meta: { title: 'Voxel to Mesh' },
      },
      '10': {
        class_type: 'SaveGLB',
        inputs: { filename_prefix: 'mesh/ComfyUI', image: '', mesh: ['9', 0] },
        _meta: { title: 'Save 3D Model' },
      },
      '13': {
        class_type: 'CLIPVisionEncode',
        inputs: { crop: 'center', clip_vision: ['1', 1], image: ['2', 0] },
        _meta: { title: 'CLIP Vision Encode' },
      },
    } as ComfyApiWorkflow,
  },
];
