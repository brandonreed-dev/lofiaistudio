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
 *
 * `image_sdxl_base` is the SDXL-style text/image-to-image graph:
 * CheckpointLoaderSimple → CLIPTextEncode ×2 → KSampler → EmptyLatentImage →
 * VAEDecode → SaveImage. Width/height/batch/seed/steps/cfg/sampler/scheduler
 * are injected by `class_type`; the image-to-image path swaps in
 * LoadImage → VAEEncode automatically at run time.
 *
 * `video_wan22_ti2v` is the Wan 2.2 TI2V-5B text/image-to-video graph:
 * UNETLoader → CLIPLoader → VAELoader → ModelSamplingSD3 → CLIPTextEncode ×2 →
 * Wan22ImageToVideoLatent → KSampler → VAEDecode → CreateVideo → SaveVideo.
 * Width/height/frames/fps/seed/steps/cfg/sampler/scheduler/unet/clip/vae are
 * injected by `class_type`; the image-to-video path wires `LoadImage` into
 * `Wan22ImageToVideoLatent.start_image` at run time. The bundled unet/clip/vae
 * names are placeholders — selecting this workflow always re-injects the
 * chosen video model's own Wan dependencies.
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
  {
    name: 'image_sdxl_base',
    workflow: {
      '1': {
        class_type: 'CheckpointLoaderSimple',
        inputs: { ckpt_name: 'sd_xl_base_1.0.safetensors' },
        _meta: { title: 'Load Checkpoint' },
      },
      '2': {
        class_type: 'CLIPTextEncode',
        inputs: { text: 'a scenic landscape, high quality', clip: ['1', 1] },
        _meta: { title: 'CLIP Text Encode (Prompt)' },
      },
      '3': {
        class_type: 'CLIPTextEncode',
        inputs: { text: 'low quality, blurry', clip: ['1', 1] },
        _meta: { title: 'CLIP Text Encode (Negative)' },
      },
      '4': {
        class_type: 'KSampler',
        inputs: {
          seed: 42,
          steps: 20,
          cfg: 7.5,
          sampler_name: 'euler',
          scheduler: 'normal',
          denoise: 1.0,
          model: ['1', 0],
          positive: ['2', 0],
          negative: ['3', 0],
          latent_image: ['5', 0],
        },
        _meta: { title: 'KSampler' },
      },
      '5': {
        class_type: 'EmptyLatentImage',
        inputs: { width: 512, height: 512, batch_size: 1 },
        _meta: { title: 'Empty Latent Image' },
      },
      '6': {
        class_type: 'VAEDecode',
        inputs: { samples: ['4', 0], vae: ['1', 2] },
        _meta: { title: 'VAE Decode' },
      },
      '7': {
        class_type: 'SaveImage',
        inputs: { filename_prefix: 'LoFi_AI_Studio', images: ['6', 0] },
        _meta: { title: 'Save Image' },
      },
    } as ComfyApiWorkflow,
  },
  {
    name: 'video_wan22_ti2v',
    workflow: {
      '37': {
        class_type: 'UNETLoader',
        inputs: { unet_name: 'wan2.2_ti2v_5B_fp16.safetensors', weight_dtype: 'default' },
        _meta: { title: 'Load Diffusion Model' },
      },
      '38': {
        class_type: 'CLIPLoader',
        inputs: {
          clip_name: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors',
          type: 'wan',
          device: 'default',
        },
        _meta: { title: 'Load CLIP' },
      },
      '39': {
        class_type: 'VAELoader',
        inputs: { vae_name: 'wan_2.1_vae.safetensors' },
        _meta: { title: 'Load VAE' },
      },
      '48': {
        class_type: 'ModelSamplingSD3',
        inputs: { shift: 8, model: ['37', 0] },
        _meta: { title: 'ModelSamplingSD3' },
      },
      '6': {
        class_type: 'CLIPTextEncode',
        inputs: { text: 'a cinematic shot of a scenic landscape', clip: ['38', 0] },
        _meta: { title: 'CLIP Text Encode (Prompt)' },
      },
      '7': {
        class_type: 'CLIPTextEncode',
        inputs: { text: 'blurry, low quality, static frame', clip: ['38', 0] },
        _meta: { title: 'CLIP Text Encode (Negative)' },
      },
      '55': {
        class_type: 'Wan22ImageToVideoLatent',
        inputs: {
          width: 768,
          height: 512,
          length: 81,
          batch_size: 1,
          vae: ['39', 0],
        },
        _meta: { title: 'Wan22ImageToVideoLatent' },
      },
      '3': {
        class_type: 'KSampler',
        inputs: {
          seed: 42,
          steps: 15,
          cfg: 5,
          sampler_name: 'uni_pc',
          scheduler: 'simple',
          denoise: 1,
          model: ['48', 0],
          positive: ['6', 0],
          negative: ['7', 0],
          latent_image: ['55', 0],
        },
        _meta: { title: 'KSampler' },
      },
      '8': {
        class_type: 'VAEDecode',
        inputs: { samples: ['3', 0], vae: ['39', 0] },
        _meta: { title: 'VAE Decode' },
      },
      '57': {
        class_type: 'CreateVideo',
        inputs: { fps: 20, images: ['8', 0] },
        _meta: { title: 'Create Video' },
      },
      '58': {
        class_type: 'SaveVideo',
        inputs: {
          filename_prefix: 'video/LoFi_AI_Studio',
          format: 'auto',
          codec: 'auto',
          'video-preview': '',
          video: ['57', 0],
        },
        _meta: { title: 'Save Video' },
      },
    } as ComfyApiWorkflow,
  },
];
