import type {
  ImageGenerationParams,
  ImageModel,
  Model,
  Model3DGenerationParams,
  Model3DModel,
  Modality,
  RuntimeStatus,
  VideoGenerationParams,
  VideoModel,
} from '@lofiaistudio/shared';
import { defined, newId } from '@lofiaistudio/shared';
import { BaseRuntimeAdapter, type ImageAdapter, type VideoAdapter, type Model3DAdapter } from './base.js';
import { applyWorkflowOverrides, comfyWorkflowLibrary } from '../services/comfyWorkflowLibrary.js';
import { DEFAULT_COMFY_WORKFLOWS } from '../services/comfyDefaultWorkflows.js';
import { persistOutputs } from '../services/outputs.js';
import { classifyComfyOutputs } from '../services/comfyOutputs.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('comfyui');

interface ComfyUINode {
  class_type: string;
  inputs: Record<string, unknown>;
}

interface ComfyUIWorkflow {
  [nodeId: string]: ComfyUINode;
}

interface ComfyUIPromptRequest {
  prompt: ComfyUIWorkflow;
  client_id?: string;
}

interface ComfyUIAsset {
  filename: string;
  subfolder: string;
  type: string;
  format?: string;
}

interface ComfyUIHistoryResponse {
  [promptId: string]: {
    outputs: {
      [nodeId: string]: {
        images?: ComfyUIAsset[];
        gifs?: ComfyUIAsset[];
        videos?: ComfyUIAsset[];
        audio?: ComfyUIAsset;
        text?: string;
        meshes?: ComfyUIAsset[];
        glbs?: ComfyUIAsset[];
        /** Newer ComfyUI core 3D nodes report under `3d`. */
        '3d'?: ComfyUIAsset[];
      };
    };
  };
}

interface CheckpointLoaderInfo {
  CheckpointLoaderSimple?: {
    input?: {
      required?: {
        ckpt_name?: [string[]];
      };
    };
  };
}

/** Image-only checkpoints (e.g. Hunyuan3D v2) list under their own loader. */
interface ImageOnlyCheckpointLoaderInfo {
  ImageOnlyCheckpointLoader?: {
    input?: {
      required?: {
        ckpt_name?: [string[]];
      };
    };
  };
}

interface LoaderInfoResponse {
  UNETLoader?: {
    input?: {
      required?: {
        unet_name?: [string[]];
      };
    };
  };
  CLIPLoader?: {
    input?: {
      required?: {
        clip_name?: [string[]];
      };
    };
  };
  VAELoader?: {
    input?: {
      required?: {
        vae_name?: [string[]];
      };
    };
  };
}

interface WorkflowOutputs {
  images: string[];
  videos: string[];
  models: string[];
}

type ComfyVideoParams = VideoGenerationParams & {
  steps?: number;
  cfgScale?: number;
  sampler?: string;
  scheduler?: string;
  width?: number;
  height?: number;
};

/**
 * Negative prompt the bundled Wan template falls back to when the panel sends
 * nothing — the same guardrail list the previous hardcoded graph used.
 */
const WAN_DEFAULT_NEGATIVE_PROMPT =
  'oversaturated, overexposed, static frame, blurry details, subtitles, style transfer, painting, illustration, frozen image, dull scene, worst quality, low quality, jpeg artifacts, ugly, deformed, extra fingers, bad hands, bad face, malformed limbs, fused fingers, chaotic background, duplicate people, walking backward';

export class ComfyUIAdapter extends BaseRuntimeAdapter implements ImageAdapter, VideoAdapter, Model3DAdapter {
  readonly type = 'comfyui' as const;
  private _clientId: string;

  constructor(endpoint: string = 'http://localhost:8188') {
    super(endpoint);
    this._clientId = newId();
  }

  getSupportedModalities(): Modality[] {
    return ['image', 'video', '3d'];
  }

  async connect(): Promise<boolean> {
    try {
      const response = await fetch(`${this._endpoint}/system_stats`);
      if (response.ok) {
        this._connected = true;
        await this.getModels();
        return true;
      }
    } catch (error) {
      log.error({ err: error }, 'Failed to connect to ComfyUI:');
    }

    this._connected = false;
    return false;
  }

  async disconnect(): Promise<void> {
    this._connected = false;
    this._models = [];
  }

  async getStatus(): Promise<RuntimeStatus> {
    try {
      const response = await fetch(`${this._endpoint}/system_stats`);
      if (response.ok) {
        const data = (await response.json()) as {
          system: { devices: Array<{ vram_total: number; vram_used: number }> };
        };

        const device = data.system?.devices?.[0];
        const models = await this.getModels();

        return {
          type: this.type,
          connected: true,
          endpoint: this._endpoint,
          models,
          ...defined('vramUsage', device?.vram_used),
          ...defined('vramTotal', device?.vram_total),
        };
      }
    } catch (error) {
      log.error({ err: error }, 'Failed to get ComfyUI status:');
    }

    return {
      type: this.type,
      connected: false,
      endpoint: this._endpoint,
      models: [],
    };
  }

  async getModels(): Promise<Model[]> {
    try {
      const [checkpointInfo, imageOnlyInfo, unetInfo, clipInfo, vaeInfo] = await Promise.all([
        this.fetchObjectInfo<CheckpointLoaderInfo>('CheckpointLoaderSimple').catch((): CheckpointLoaderInfo => ({})),
        this.fetchObjectInfo<ImageOnlyCheckpointLoaderInfo>('ImageOnlyCheckpointLoader').catch(
          (): ImageOnlyCheckpointLoaderInfo => ({}),
        ),
        this.fetchObjectInfo<LoaderInfoResponse>('UNETLoader').catch((): LoaderInfoResponse => ({})),
        this.fetchObjectInfo<LoaderInfoResponse>('CLIPLoader').catch((): LoaderInfoResponse => ({})),
        this.fetchObjectInfo<LoaderInfoResponse>('VAELoader').catch((): LoaderInfoResponse => ({})),
      ]);

      const checkpoints = checkpointInfo.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] ?? [];
      // Image-only checkpoints (Hunyuan3D v2 etc.) live under their own loader.
      const imageOnlyCheckpoints = imageOnlyInfo.ImageOnlyCheckpointLoader?.input?.required?.ckpt_name?.[0] ?? [];
      const unets = unetInfo.UNETLoader?.input?.required?.unet_name?.[0] ?? [];
      const clips = clipInfo.CLIPLoader?.input?.required?.clip_name?.[0] ?? [];
      const vaes = vaeInfo.VAELoader?.input?.required?.vae_name?.[0] ?? [];

      // 3D families appear in the unet list and the image-only checkpoint list.
      // Compute the matcher before the image list so an image-only 3D checkpoint
      // (e.g. hunyuan_3d_v2.1.safetensors, which ComfyUI lists under *both*
      // CheckpointLoaderSimple and ImageOnlyCheckpointLoader) is not also offered
      // as a text-to-image model. One file must resolve to one modality.
      const model3DKeywords = ['trellis', 'hunyuan3d', 'triposr', 'instantmesh', 'crm', 'wonder3d', '3d'];
      const matches3D = (name: string): boolean => {
        const lower = name.toLowerCase();
        return model3DKeywords.some((kw) => lower.includes(kw));
      };
      const isVideoUnet = (name: string): boolean => {
        const lower = name.toLowerCase();
        return lower.includes('wan') && (lower.includes('ti2v') || lower.includes('i2v') || lower.includes('video'));
      };
      // Every name that will be offered as a 3D model, from either source list.
      // An image checkpoint carrying one of these names is the same file seen
      // through another loader, so it must not also appear as a text-to-image
      // model: one file resolves to one modality.
      const model3DNames = new Set([
        ...imageOnlyCheckpoints.filter((name: string) => matches3D(name)),
        ...unets.filter((name: string) => !isVideoUnet(name) && matches3D(name)),
      ]);

      const imageModels: ImageModel[] = checkpoints
        .filter((name: string) => !model3DNames.has(name))
        .map((name: string) => ({
          id: name,
          name: name.replace('.safetensors', '').replace('.ckpt', ''),
          modality: 'image',
          status: 'unloaded',
          runtime: 'comfyui',
          defaultWidth: 512,
          defaultHeight: 512,
          maxBatchSize: 4,
          metadata: {
            filename: name,
          },
        }));

      const wanClip = clips.find((name: string) => name.toLowerCase().includes('umt5'));
      const wanVae = vaes.find(
        (name: string) => name.toLowerCase().includes('wan') && name.toLowerCase().includes('vae'),
      );

      const videoModels: VideoModel[] = unets
        .filter((name: string) => {
          const lower = name.toLowerCase();
          return lower.includes('wan') && (lower.includes('ti2v') || lower.includes('i2v') || lower.includes('video'));
        })
        .map((name: string) => ({
          id: name,
          name: name.replace('.safetensors', ''),
          modality: 'video',
          status: 'unloaded',
          runtime: 'comfyui',
          maxFrames: 81,
          defaultFps: 20,
          metadata: {
            filename: name,
            clipName: wanClip ?? clips[0],
            vaeName: wanVae ?? vaes[0],
          },
        }));

      const model3DModels: Model3DModel[] = unets
        .filter((name: string) => !isVideoUnet(name) && matches3D(name))
        .map((name: string) => ({
          id: name,
          name: name.replace('.safetensors', ''),
          modality: '3d' as const,
          status: 'unloaded' as const,
          runtime: 'comfyui' as const,
          defaultFormat: 'glb' as const,
          supportsTexturing: true,
          supportsImageTo3D: true,
          maxBatchSize: 1,
          metadata: {
            filename: name,
            clipName: clips[0],
            vaeName: vaes[0],
          },
        }));

      // Image-only 3D checkpoints (e.g. hunyuan_3d_v2.1.safetensors) — these
      // power the Hunyuan3D image-to-3D graph and never appear under UNETLoader.
      const imageOnly3DModels: Model3DModel[] = imageOnlyCheckpoints
        .filter((name: string) => matches3D(name))
        .map((name: string) => ({
          id: name,
          name: name.replace('.safetensors', ''),
          modality: '3d' as const,
          status: 'unloaded' as const,
          runtime: 'comfyui' as const,
          defaultFormat: 'glb' as const,
          supportsTexturing: true,
          supportsImageTo3D: true,
          maxBatchSize: 1,
          metadata: {
            filename: name,
            loader: 'ImageOnlyCheckpointLoader',
          },
        }));

      // A file can appear in both 3D lists (an image-only checkpoint that a custom
      // UNETLoader also exposes). Keep one row, preferring the image-only entry
      // because its `loader` metadata is what routes Hunyuan to the right graph.
      const model3DById = new Map<string, Model3DModel>();
      for (const model of [...imageOnly3DModels, ...model3DModels]) {
        if (!model3DById.has(model.id)) model3DById.set(model.id, model);
      }
      this._models = [...imageModels, ...videoModels, ...model3DById.values()];
      return this._models;
    } catch (error) {
      log.error({ err: error }, 'Failed to fetch ComfyUI models:');
      return [];
    }
  }

  async loadModel(modelId: string): Promise<boolean> {
    const model = this._models.find((entry) => entry.id === modelId);
    if (model) {
      model.status = 'loaded';
      return true;
    }
    return false;
  }

  async unloadModel(modelId: string): Promise<boolean> {
    const model = this._models.find((entry) => entry.id === modelId);
    if (model) {
      model.status = 'unloaded';
      return true;
    }
    return false;
  }

  async textToImage(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    params: ImageGenerationParams,
  ): Promise<{ images: string[]; seeds: number[] }> {
    const seed = params.seed ?? Math.floor(Math.random() * 2147483647);

    const workflow = await this.buildImageWorkflow(modelId, params, {
      seed,
      prompt,
      negativePrompt,
      uploadedImage: null,
    });

    const outputs = await this.executeWorkflow(workflow, 600);
    if (outputs.images.length === 0) {
      throw new Error('ComfyUI did not return an image file');
    }

    return {
      images: await persistOutputs('images', outputs.images, { seed }),
      seeds: [seed],
    };
  }

  async imageToImage(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    referenceImage: string,
    params: ImageGenerationParams,
  ): Promise<{ images: string[]; seeds: number[] }> {
    const seed = params.seed ?? Math.floor(Math.random() * 2147483647);
    const uploadedFilename = await this.uploadImageToComfyUI(referenceImage);

    const workflow = await this.buildImageWorkflow(modelId, params, {
      seed,
      prompt,
      negativePrompt,
      uploadedImage: uploadedFilename,
    });

    const outputs = await this.executeWorkflow(workflow, 600);
    if (outputs.images.length === 0) {
      throw new Error('ComfyUI did not return an image file');
    }

    return {
      images: await persistOutputs('images', outputs.images, { seed }),
      seeds: [seed],
    };
  }

  /**
   * Builds the API-format workflow for an image generation run:
   *  1. `params.workflowId` — a saved Studio/ComfyUI workflow (generation
   *     values injected by node `class_type`).
   *  2. The built-in SDXL-style template otherwise (legacy behavior).
   */
  private async buildImageWorkflow(
    modelId: string,
    params: ImageGenerationParams,
    args: {
      seed: number;
      prompt: string;
      negativePrompt: string | null;
      uploadedImage: string | null;
    },
  ): Promise<ComfyUIWorkflow> {
    if (params.workflowId) {
      const base = comfyWorkflowLibrary.readWorkflow(params.workflowId);
      const workflow = JSON.parse(JSON.stringify(base)) as ComfyUIWorkflow;
      const denoise = params.strength ?? params.denoisingStrength;
      return applyWorkflowOverrides(workflow, {
        checkpoint: modelId,
        ...defined('imageFilename', args.uploadedImage ?? undefined),
        seed: args.seed,
        ...defined('steps', params.steps),
        ...defined('cfgScale', params.cfgScale),
        ...defined('sampler', params.sampler),
        ...defined('scheduler', params.scheduler),
        ...defined('width', params.width),
        ...defined('height', params.height),
        ...defined('batchSize', params.batchSize),
        ...defined('denoise', denoise),
        prompt: args.prompt,
        negativePrompt: args.negativePrompt,
      });
    }

    if (args.uploadedImage) {
      return this.sdxlImageToImageTemplate(modelId, params, {
        ...args,
        uploadedImage: args.uploadedImage,
      });
    }
    return this.sdxlTextToImageTemplate(modelId, params, args);
  }

  /** Legacy generic text-to-image template (SDXL-style checkpoint graph). */
  private sdxlTextToImageTemplate(
    modelId: string,
    params: ImageGenerationParams,
    args: { seed: number; prompt: string; negativePrompt: string | null },
  ): ComfyUIWorkflow {
    return {
      '1': {
        class_type: 'CheckpointLoaderSimple',
        inputs: {
          ckpt_name: modelId,
        },
      },
      '2': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: args.prompt,
          clip: ['1', 1],
        },
      },
      '3': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: args.negativePrompt || '',
          clip: ['1', 1],
        },
      },
      '4': {
        class_type: 'KSampler',
        inputs: {
          seed: args.seed,
          steps: params.steps || 20,
          cfg: params.cfgScale || 7.5,
          sampler_name: params.sampler || 'euler',
          scheduler: params.scheduler || 'normal',
          denoise: 1.0,
          model: ['1', 0],
          positive: ['2', 0],
          negative: ['3', 0],
          latent_image: ['5', 0],
        },
      },
      '5': {
        class_type: 'EmptyLatentImage',
        inputs: {
          width: params.width || 512,
          height: params.height || 512,
          batch_size: params.batchSize || 1,
        },
      },
      '6': {
        class_type: 'VAEDecode',
        inputs: {
          samples: ['4', 0],
          vae: ['1', 2],
        },
      },
      '7': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'LoFi_AI_Studio',
          images: ['6', 0],
        },
      },
    };
  }

  /** Legacy generic image-to-image template (reference image → VAEEncode). */
  private sdxlImageToImageTemplate(
    modelId: string,
    params: ImageGenerationParams,
    args: { seed: number; prompt: string; negativePrompt: string | null; uploadedImage: string },
  ): ComfyUIWorkflow {
    return {
      '1': {
        class_type: 'CheckpointLoaderSimple',
        inputs: {
          ckpt_name: modelId,
        },
      },
      '2': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: args.prompt,
          clip: ['1', 1],
        },
      },
      '3': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: args.negativePrompt || '',
          clip: ['1', 1],
        },
      },
      '4': {
        class_type: 'LoadImage',
        inputs: {
          image: args.uploadedImage,
        },
      },
      '5': {
        class_type: 'VAEEncode',
        inputs: {
          pixels: ['4', 0],
          vae: ['1', 2],
        },
      },
      '6': {
        class_type: 'KSampler',
        inputs: {
          seed: args.seed,
          steps: params.steps || 20,
          cfg: params.cfgScale || 7.5,
          sampler_name: params.sampler || 'euler',
          scheduler: params.scheduler || 'normal',
          denoise: params.strength ?? params.denoisingStrength ?? 0.7,
          model: ['1', 0],
          positive: ['2', 0],
          negative: ['3', 0],
          latent_image: ['5', 0],
        },
      },
      '7': {
        class_type: 'VAEDecode',
        inputs: {
          samples: ['6', 0],
          vae: ['1', 2],
        },
      },
      '8': {
        class_type: 'SaveImage',
        inputs: {
          filename_prefix: 'LoFi_AI_Studio_i2i',
          images: ['7', 0],
        },
      },
    };
  }

  async textToVideo(
    modelId: string,
    prompt: string,
    params: VideoGenerationParams,
    negativePrompt: string | null = null,
  ): Promise<{ videoFile: string; duration: number; frames: number }> {
    const seed = params.seed ?? Math.floor(Math.random() * 2147483647);

    const { workflow, frames, fps } = await this.buildVideoWorkflow(modelId, params, {
      seed,
      prompt,
      negativePrompt,
      uploadedImage: null,
    });

    const outputs = await this.executeWorkflow(workflow, 900);
    const [video] = outputs.videos;
    if (!video) {
      throw new Error('ComfyUI did not return a video file');
    }
    const [videoFile] = await persistOutputs('videos', [video], { seed });
    if (!videoFile) {
      throw new Error('ComfyUI did not return a video file');
    }

    return {
      videoFile,
      duration: frames / fps,
      frames,
    };
  }

  async imageToVideo(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    referenceImage: string,
    params: VideoGenerationParams,
  ): Promise<{ videoFile: string; duration: number; frames: number }> {
    const seed = params.seed ?? Math.floor(Math.random() * 2147483647);
    const uploadedImage = await this.uploadImageToComfyUI(referenceImage);

    const { workflow, frames, fps } = await this.buildVideoWorkflow(modelId, params, {
      seed,
      prompt,
      negativePrompt,
      uploadedImage,
    });

    const outputs = await this.executeWorkflow(workflow, 900);
    const [video] = outputs.videos;
    if (!video) {
      throw new Error('ComfyUI did not return a video file');
    }
    const [videoFile] = await persistOutputs('videos', [video], { seed });
    if (!videoFile) {
      throw new Error('ComfyUI did not return a video file');
    }

    return {
      videoFile,
      duration: frames / fps,
      frames,
    };
  }

  /**
   * Builds the API-format workflow for a video generation run:
   *  1. `params.workflowId` — a saved Studio/ComfyUI workflow (generation
   *     values injected by node `class_type`).
   *  2. The bundled Wan 2.2 TI2V template otherwise, which serves both
   *     text-to-video and image-to-video: the reference image is wired into
   *     `Wan22ImageToVideoLatent.start_image`.
   */
  private async buildVideoWorkflow(
    modelId: string,
    params: VideoGenerationParams,
    args: {
      seed: number;
      prompt: string;
      negativePrompt: string | null;
      uploadedImage: string | null;
    },
  ): Promise<{ workflow: ComfyUIWorkflow; frames: number; fps: number }> {
    const videoParams = params as ComfyVideoParams;
    const videoModel = await this.getVideoModel(modelId);
    const frames = videoParams.frames || 81;
    const fps = videoParams.fps || videoModel.defaultFps || 20;
    const clipName = String(videoModel.metadata?.clipName || '');
    const vaeName = String(videoModel.metadata?.vaeName || '');

    if (params.workflowId) {
      const base = comfyWorkflowLibrary.readWorkflow(params.workflowId);
      const workflow = JSON.parse(JSON.stringify(base)) as ComfyUIWorkflow;
      return {
        workflow: applyWorkflowOverrides(workflow, {
          checkpoint: modelId,
          ...defined('imageFilename', args.uploadedImage ?? undefined),
          seed: args.seed,
          ...defined('steps', videoParams.steps),
          ...defined('cfgScale', videoParams.cfgScale),
          ...defined('sampler', videoParams.sampler),
          ...defined('scheduler', videoParams.scheduler),
          ...defined('width', videoParams.width),
          ...defined('height', videoParams.height),
          ...defined('frames', frames),
          ...defined('fps', fps),
          ...defined('clipName', clipName),
          ...defined('vaeName', vaeName),
          prompt: args.prompt,
          negativePrompt: args.negativePrompt,
        }),
        frames,
        fps,
      };
    }

    const templateArgs = {
      seed: args.seed,
      prompt: args.prompt,
      negativePrompt: args.negativePrompt,
      frames,
      fps,
      clipName,
      vaeName,
      unetName: modelId,
    };
    return {
      workflow: args.uploadedImage
        ? this.wanImageToVideoTemplate(videoParams, templateArgs, args.uploadedImage)
        : this.wanTextToVideoTemplate(videoParams, templateArgs),
      frames,
      fps,
    };
  }

  /**
   * Legacy generic text-to-video template (Wan 2.2 TI2V-5B graph). The model's
   * own UMT5 CLIP and Wan VAE come from the model metadata, so the selected
   * video model only has to supply the UNET.
   */
  private wanTextToVideoTemplate(
    videoParams: ComfyVideoParams,
    args: {
      seed: number;
      prompt: string;
      negativePrompt: string | null;
      frames: number;
      fps: number;
      clipName: string;
      vaeName: string;
      /** Selected video model — becomes the `UNETLoader.unet_name`. */
      unetName: string;
    },
  ): ComfyUIWorkflow {
    return {
      '3': {
        class_type: 'KSampler',
        inputs: {
          seed: args.seed,
          steps: videoParams.steps || 15,
          cfg: videoParams.cfgScale || 5,
          sampler_name: videoParams.sampler || 'uni_pc',
          scheduler: videoParams.scheduler || 'simple',
          denoise: 1,
          model: ['48', 0],
          positive: ['6', 0],
          negative: ['7', 0],
          latent_image: ['55', 0],
        },
      },
      '6': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: args.prompt,
          clip: ['38', 0],
        },
      },
      '7': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: args.negativePrompt || WAN_DEFAULT_NEGATIVE_PROMPT,
          clip: ['38', 0],
        },
      },
      '8': {
        class_type: 'VAEDecode',
        inputs: {
          samples: ['3', 0],
          vae: ['39', 0],
        },
      },
      '37': {
        class_type: 'UNETLoader',
        inputs: {
          unet_name: args.unetName,
          weight_dtype: 'default',
        },
      },
      '38': {
        class_type: 'CLIPLoader',
        inputs: {
          clip_name: args.clipName,
          type: 'wan',
          device: 'default',
        },
      },
      '39': {
        class_type: 'VAELoader',
        inputs: {
          vae_name: args.vaeName,
        },
      },
      '48': {
        class_type: 'ModelSamplingSD3',
        inputs: {
          shift: 8,
          model: ['37', 0],
        },
      },
      '55': {
        class_type: 'Wan22ImageToVideoLatent',
        inputs: {
          width: videoParams.width || 768,
          height: videoParams.height || 512,
          length: args.frames,
          batch_size: 1,
          vae: ['39', 0],
        },
      },
      '57': {
        class_type: 'CreateVideo',
        inputs: {
          fps: args.fps,
          images: ['8', 0],
        },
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
      },
    };
  }

  /**
   * Bundled Wan 2.2 TI2V-5B graph for image-to-video. Identical to the
   * text-to-video template except the uploaded reference image is wired into
   * `Wan22ImageToVideoLatent.start_image`, which ComfyUI encodes into the first
   * frames of the latent and masks as "preserve".
   */
  private wanImageToVideoTemplate(
    videoParams: ComfyVideoParams,
    args: {
      seed: number;
      prompt: string;
      negativePrompt: string | null;
      frames: number;
      fps: number;
      clipName: string;
      vaeName: string;
      /** Selected video model — becomes the `UNETLoader.unet_name`. */
      unetName: string;
    },
    uploadedImage: string,
  ): ComfyUIWorkflow {
    const workflow = this.wanTextToVideoTemplate(videoParams, args);
    const latent = workflow['55'];
    if (latent) {
      // `2` is unused by the text-to-video graph, so the reference-image node
      // can be added without renumbering anything.
      workflow['2'] = {
        class_type: 'LoadImage',
        inputs: { image: uploadedImage },
      };
      latent.inputs.start_image = ['2', 0];
    }
    return workflow;
  }

  async textTo3D(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    params: Model3DGenerationParams,
  ): Promise<{ modelFiles: string[]; seeds: number[] }> {
    const model3D = await this.getModel3D(modelId);
    const seed = params.seed ?? Math.floor(Math.random() * 2147483647);

    const workflow = await this.build3DWorkflow(model3D, params, {
      seed,
      prompt,
      negativePrompt,
      uploadedImage: null,
    });

    const outputs = await this.executeWorkflow(workflow, 900);
    if (outputs.models.length === 0) {
      throw new Error('ComfyUI did not return a 3D model file');
    }

    return {
      modelFiles: await persistOutputs('3d', outputs.models, { seed }),
      seeds: [seed],
    };
  }

  async imageTo3D(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    referenceImage: string,
    params: Model3DGenerationParams,
  ): Promise<{ modelFiles: string[]; seeds: number[] }> {
    const model3D = await this.getModel3D(modelId);
    const seed = params.seed ?? Math.floor(Math.random() * 2147483647);
    const uploadedImage = await this.uploadImageToComfyUI(referenceImage);

    const workflow = await this.build3DWorkflow(model3D, params, {
      seed,
      prompt,
      negativePrompt,
      uploadedImage,
    });

    const outputs = await this.executeWorkflow(workflow, 900);
    if (outputs.models.length === 0) {
      throw new Error('ComfyUI did not return a 3D model file');
    }

    return {
      modelFiles: await persistOutputs('3d', outputs.models, { seed }),
      seeds: [seed],
    };
  }

  /**
   * Builds the API-format workflow for a 3D generation run:
   *  1. `params.workflowId` — a saved Studio/ComfyUI workflow (generation
   *     values injected by node `class_type`).
   *  2. The bundled Hunyuan3D template for image-only checkpoints
   *     (e.g. hunyuan_3d_v2.1.safetensors).
   *  3. The generic Trellis-style template otherwise (legacy behavior).
   */
  private async build3DWorkflow(
    model3D: Model3DModel,
    params: Model3DGenerationParams,
    args: {
      seed: number;
      prompt: string;
      negativePrompt: string | null;
      uploadedImage: string | null;
    },
  ): Promise<ComfyUIWorkflow> {
    if (params.workflowId) {
      const base = comfyWorkflowLibrary.readWorkflow(params.workflowId);
      const workflow = JSON.parse(JSON.stringify(base)) as ComfyUIWorkflow;
      return applyWorkflowOverrides(workflow, {
        checkpoint: model3D.id,
        ...defined('imageFilename', args.uploadedImage ?? undefined),
        seed: args.seed,
        ...defined('steps', params.steps),
        ...defined('cfgScale', params.cfgScale),
        ...defined('octreeResolution', params.octreeResolution),
        ...defined('meshThreshold', params.meshThreshold),
        prompt: args.prompt,
        negativePrompt: args.negativePrompt,
      });
    }

    // Image-only checkpoints (Hunyuan3D v2) run the bundled image-to-3D graph;
    // they cannot do text-to-3D without a saved workflow that provides one.
    if (model3D.metadata?.loader === 'ImageOnlyCheckpointLoader') {
      if (!args.uploadedImage) {
        throw new Error(
          `${model3D.id} is an image-to-3D checkpoint — switch to Image-to-3D mode (or select a workflow that supports text-to-3D).`,
        );
      }
      const template = DEFAULT_COMFY_WORKFLOWS.find((w) => w.name === '3d_hunyuans3d');
      if (!template) throw new Error('Bundled Hunyuan3D workflow is missing');
      const workflow = JSON.parse(JSON.stringify(template.workflow)) as ComfyUIWorkflow;
      return applyWorkflowOverrides(workflow, {
        checkpoint: model3D.id,
        imageFilename: args.uploadedImage,
        seed: args.seed,
        ...defined('steps', params.steps),
        ...defined('cfgScale', params.cfgScale),
        ...defined('octreeResolution', params.octreeResolution),
        ...defined('meshThreshold', params.meshThreshold),
      });
    }

    // Generic 3D generation workflow using Trellis/Hunyuan3D-style custom nodes.
    // This workflow uses the common pattern: UNETLoader → KSampler → 3D decode → Save.
    // The exact node names may vary by custom node pack; this provides a reasonable default.
    return args.uploadedImage
      ? this.trellisImageTo3DTemplate(model3D, params, args)
      : this.trellisTextTo3DTemplate(model3D, params, args);
  }

  /** Legacy generic text-to-3D template (UNETLoader → KSampler → Save3DModel). */
  private trellisTextTo3DTemplate(
    model3D: Model3DModel,
    params: Model3DGenerationParams,
    args: { seed: number; prompt: string; negativePrompt: string | null },
  ): ComfyUIWorkflow {
    const format = params.format || model3D.defaultFormat || 'glb';
    return {
      '1': {
        class_type: 'UNETLoader',
        inputs: {
          unet_name: model3D.id,
          weight_dtype: 'default',
        },
      },
      '2': {
        class_type: 'CLIPLoader',
        inputs: {
          clip_name: String(model3D.metadata?.clipName || ''),
          type: 'sd3',
          device: 'default',
        },
      },
      '3': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: args.prompt,
          clip: ['2', 0],
        },
      },
      '4': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: args.negativePrompt || 'low quality, blurry, distorted, incomplete',
          clip: ['2', 0],
        },
      },
      '5': {
        class_type: 'EmptyLatentImage',
        inputs: {
          width: 512,
          height: 512,
          batch_size: params.batchSize || 1,
        },
      },
      '6': {
        class_type: 'KSampler',
        inputs: {
          seed: args.seed,
          steps: params.steps || 25,
          cfg: params.cfgScale || 7.5,
          sampler_name: 'dpmpp_2m',
          scheduler: 'karras',
          denoise: params.denoisingStrength ?? 1.0,
          model: ['1', 0],
          positive: ['3', 0],
          negative: ['4', 0],
          latent_image: ['5', 0],
        },
      },
      '7': {
        class_type: 'VAEDecode',
        inputs: {
          samples: ['6', 0],
          vae: ['8', 0],
        },
      },
      '8': {
        class_type: 'VAELoader',
        inputs: {
          vae_name: String(model3D.metadata?.vaeName || ''),
        },
      },
      '9': {
        class_type: 'Save3DModel',
        inputs: {
          filename_prefix: '3d/LoFi_AI_Studio',
          format,
          mesh: ['7', 0],
          texture_resolution: params.textureResolution || 1024,
        },
      },
    };
  }

  /** Legacy generic image-to-3D template (reference image → VAEEncode → KSampler → Save3DModel). */
  private trellisImageTo3DTemplate(
    model3D: Model3DModel,
    params: Model3DGenerationParams,
    args: { seed: number; prompt: string; negativePrompt: string | null; uploadedImage: string | null },
  ): ComfyUIWorkflow {
    const format = params.format || model3D.defaultFormat || 'glb';
    return {
      '1': {
        class_type: 'UNETLoader',
        inputs: {
          unet_name: model3D.id,
          weight_dtype: 'default',
        },
      },
      '2': {
        class_type: 'CLIPLoader',
        inputs: {
          clip_name: String(model3D.metadata?.clipName || ''),
          type: 'sd3',
          device: 'default',
        },
      },
      '3': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: args.prompt,
          clip: ['2', 0],
        },
      },
      '4': {
        class_type: 'CLIPTextEncode',
        inputs: {
          text: args.negativePrompt || 'low quality, blurry, distorted, incomplete',
          clip: ['2', 0],
        },
      },
      '5': {
        class_type: 'LoadImage',
        inputs: {
          image: args.uploadedImage ?? '',
        },
      },
      '6': {
        class_type: 'VAEEncode',
        inputs: {
          pixels: ['5', 0],
          vae: ['8', 0],
        },
      },
      '7': {
        class_type: 'KSampler',
        inputs: {
          seed: args.seed,
          steps: params.steps || 25,
          cfg: params.cfgScale || 7.5,
          sampler_name: 'dpmpp_2m',
          scheduler: 'karras',
          denoise: params.denoisingStrength ?? 1.0,
          model: ['1', 0],
          positive: ['3', 0],
          negative: ['4', 0],
          latent_image: ['6', 0],
        },
      },
      '8': {
        class_type: 'VAELoader',
        inputs: {
          vae_name: String(model3D.metadata?.vaeName || ''),
        },
      },
      '9': {
        class_type: 'VAEDecode',
        inputs: {
          samples: ['7', 0],
          vae: ['8', 0],
        },
      },
      '10': {
        class_type: 'Save3DModel',
        inputs: {
          filename_prefix: '3d/LoFi_AI_Studio_i23d',
          format,
          mesh: ['9', 0],
          texture_resolution: params.textureResolution || 1024,
        },
      },
    };
  }

  private async getModel3D(modelId: string): Promise<Model3DModel> {
    const model = (await this.getModels()).find(
      (entry): entry is Model3DModel => entry.modality === '3d' && entry.id === modelId,
    );

    if (!model) {
      throw new Error(`3D model not found in ComfyUI: ${modelId}`);
    }

    return model;
  }

  private async getVideoModel(modelId: string): Promise<VideoModel> {
    const model = (await this.getModels()).find(
      (entry): entry is VideoModel => entry.modality === 'video' && entry.id === modelId,
    );

    if (!model) {
      throw new Error(`Video model not found in ComfyUI: ${modelId}`);
    }

    if (!model.metadata?.clipName || !model.metadata?.vaeName) {
      throw new Error(
        `Video model ${modelId} is missing Wan dependencies. Make sure the UMT5 CLIP and Wan VAE are installed in ComfyUI.`,
      );
    }

    return model;
  }

  private async fetchObjectInfo<T>(nodeName: string): Promise<T> {
    const response = await fetch(`${this._endpoint}/object_info/${nodeName}`);
    if (!response.ok) {
      throw new Error(`Failed to fetch ComfyUI object info for ${nodeName}: HTTP ${response.status}`);
    }
    return (await response.json()) as T;
  }

  private async executeWorkflow(workflow: ComfyUIWorkflow, maxAttempts: number = 300): Promise<WorkflowOutputs> {
    const response = await fetch(`${this._endpoint}/prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: workflow,
        client_id: this._clientId,
      } satisfies ComfyUIPromptRequest),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    // `prompt_id` is the field ComfyUI returns; our local name is camelCase.
    const { prompt_id: promptId } = (await response.json()) as { prompt_id: string };
    return this.waitForCompletion(promptId, maxAttempts);
  }

  private async uploadImageToComfyUI(imageData: string): Promise<string> {
    const filename = `input_${newId()}.png`;
    let imageBuffer: Buffer;

    if (imageData.startsWith('data:')) {
      const base64Data = imageData.split(',')[1] ?? '';
      imageBuffer = Buffer.from(base64Data, 'base64');
    } else if (imageData.startsWith('http')) {
      const response = await fetch(imageData);
      const arrayBuffer = await response.arrayBuffer();
      imageBuffer = Buffer.from(arrayBuffer);
    } else {
      return imageData;
    }

    const formData = new FormData();
    formData.append('image', new Blob([imageBuffer]), filename);
    formData.append('overwrite', 'true');

    const uploadResponse = await fetch(`${this._endpoint}/upload/image`, {
      method: 'POST',
      body: formData,
    });

    if (!uploadResponse.ok) {
      throw new Error(`Failed to upload image to ComfyUI: HTTP ${uploadResponse.status}`);
    }

    const result = (await uploadResponse.json()) as {
      name: string;
      subfolder?: string;
      type?: string;
    };
    return result.name;
  }

  private async waitForCompletion(promptId: string, maxAttempts: number): Promise<WorkflowOutputs> {
    let attempts = 0;

    while (attempts < maxAttempts) {
      try {
        const response = await fetch(`${this._endpoint}/history/${promptId}`);
        if (response.ok) {
          const history = (await response.json()) as ComfyUIHistoryResponse;
          const promptHistory = history[promptId];

          if (promptHistory?.outputs) {
            // Classification lives in `comfyOutputs` because ComfyUI reports
            // core video nodes (`SaveVideo`/`SaveWEBM` → `ui.PreviewVideo`)
            // under the `images` key with an `animated` flag, so the extension
            // is what actually separates a clip from a still.
            const classified = classifyComfyOutputs(Object.values(promptHistory.outputs));
            const images = classified.images.map((asset) => this.buildAssetUrl(asset));
            const videos = classified.videos.map((asset) => this.buildAssetUrl(asset));
            const models = classified.models.map((asset) => this.buildAssetUrl(asset));

            if (images.length > 0 || videos.length > 0 || models.length > 0) {
              return { images, videos, models };
            }
          }
        }
      } catch (error) {
        log.error({ err: error }, 'Error checking ComfyUI history:');
      }

      await new Promise((resolve) => setTimeout(resolve, 1000));
      attempts += 1;
    }

    throw new Error('ComfyUI job timed out');
  }

  private buildAssetUrl(asset: ComfyUIAsset): string {
    return `${this._endpoint}/view?filename=${encodeURIComponent(asset.filename)}&subfolder=${encodeURIComponent(asset.subfolder)}&type=${asset.type}`;
  }
}
