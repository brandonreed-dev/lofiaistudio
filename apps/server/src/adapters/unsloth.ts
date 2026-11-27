import type {
  AudioModel,
  AudioParams,
  ChatMessage,
  ImageGenerationParams,
  ImageModel,
  Model,
  Modality,
  RuntimeStatus,
  TextGenerationParams,
  TextModel,
  VideoGenerationParams,
  VideoModel,
  GenerationTokenUsage,
} from '@lofiaistudio/shared';
import {
  BaseRuntimeAdapter,
  type SttAdapter,
  type TtsAdapter,
  type ImageAdapter,
  type TextAdapter,
  type VideoAdapter,
  type ToolRoundMessage,
  type ToolRoundResult,
  type UsageListener,
} from './base.js';
import { openAiToolMessages, openAiToolRound } from './openaiChat.js';
import { persistOutputBytes, persistOutputs } from '../services/outputs.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('unsloth');

/**
 * Unsloth Desktop (a.k.a. Unsloth Studio) adapter.
 *
 * The desktop app runs a local, authenticated inference server (default
 * `http://localhost:8888`) with an OpenAI-compatible surface (`/v1/models`,
 * `/v1/chat/completions`, `/v1/audio/speech`, `/v1/audio/transcriptions`) plus
 * a studio surface for diffusion images/videos under `/api/inference/*`. Every
 * call takes `Authorization: Bearer sk-unsloth-…` when a key is configured
 * (Settings → API in the Unsloth app); keyless installs admit callers without
 * one.
 *
 * Unsloth owns model loading (text is resident-model based, diffusion/video
 * engines allow one loaded model), so `getModels()` reports what the app
 * currently has loaded, and generation calls validate the selection against
 * that. Produced media is archived into the Studio outputs directory so panel
 * history and the Storage panel get durable URLs.
 */

/** One entry from `GET /v1/models`. */
interface UnslothModelEntry {
  id: string;
  object?: string;
  owned_by?: string;
  /**
   * Pipeline task. Plain chat LLMs omit it; audio/image/video models carry one
   * (`automatic-speech-recognition`, `text-to-speech`, `text-to-image`,
   * `text-to-video`) — this is the only place Unsloth advertises its audio
   * models, and it is how the downloaded STT/TTS models surface.
   */
  task?: string;
  /** Whether the model is currently resident/loaded. */
  loaded?: boolean;
  /** Quantisation label, when the server reports one (e.g. `Q8_0`). */
  quant?: string;
  /** Human-readable label, when the server reports one. */
  display_name?: string;
}

interface UnslothModelListResponse {
  data?: UnslothModelEntry[];
}

/** `GET /api/inference/images/status` (diffusion engine). */
interface UnslothDiffusionStatus {
  loaded?: boolean;
  repo_id?: string | null;
  family?: string | null;
  base_repo?: string | null;
  model_kind?: string | null;
  gguf_filename?: string | null;
  device?: string | null;
  dtype?: string | null;
}

/** One persisted gallery record returned by `/images/generate`. */
interface UnslothGalleryImage {
  id: string;
  url?: string;
  seed?: number;
  batch_seed?: number | null;
  width?: number;
  height?: number;
  steps?: number;
  guidance?: number;
}

interface UnslothImageGenerateResponse {
  images?: UnslothGalleryImage[];
}

/** `GET /api/inference/video/status`. */
interface UnslothVideoStatus {
  loaded?: boolean;
  repo_id?: string | null;
  family?: string | null;
  gguf_filename?: string | null;
  model_kind?: string | null;
  device?: string | null;
}

/** Persisted clip record delivered by `GET /api/inference/video/generate-progress`. */
interface UnslothGalleryVideo {
  id: string;
  url?: string;
  num_frames?: number;
  fps?: number;
  duration_s?: number;
  seed?: number;
}

interface UnslothVideoGenerateProgress {
  active?: boolean;
  phase?: string | null;
  step?: number;
  total?: number;
  total_steps?: number;
  fraction?: number;
  video?: UnslothGalleryVideo | null;
  error?: string | null;
}

/** `GET /api/inference/audio/stt/status`. */
interface UnslothSttStatus {
  available?: boolean;
  loaded_model?: string | null;
  default_model?: string | null;
  loading?: boolean;
  models?: string[];
}

interface UnslothChatChunk {
  choices?: Array<{
    delta?: { content?: string };
    message?: { content?: string };
  }>;
  /** OpenAI-compatible usage, when the server returns it. */
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  /** llama.cpp server timings, the shape Unsloth's desktop server emits. */
  timings?: {
    prompt_n?: number;
    predicted_n?: number;
  };
}

/** Token counts from either the OpenAI `usage` block or llama.cpp `timings`. */
function usageFromUnsloth(chunk: UnslothChatChunk): GenerationTokenUsage | undefined {
  const prompt = chunk.usage?.prompt_tokens ?? chunk.timings?.prompt_n;
  const completion = chunk.usage?.completion_tokens ?? chunk.timings?.predicted_n;
  if (prompt === undefined && completion === undefined) return undefined;
  return {
    ...(prompt !== undefined ? { prompt } : {}),
    ...(completion !== undefined ? { completion } : {}),
    total: chunk.usage?.total_tokens ?? (prompt ?? 0) + (completion ?? 0),
  };
}

const DEFAULT_UNSLOTH_ENDPOINT = 'http://localhost:8888';

/** Tasks `/v1/models` tags non-chat models with (each routed to its own modality). */
const MEDIA_TASKS = new Set([
  'automatic-speech-recognition',
  'text-to-speech',
  'text-to-image',
  'text-to-video',
  'image-to-video',
]);

/** True when a `/v1/models` entry is a media model rather than a chat LLM. */
function isMediaTask(task: string | undefined): boolean {
  return task !== undefined && MEDIA_TASKS.has(task);
}

/**
 * Readable label for an audio model from `/v1/models`.
 * `qwen3-asr-0.6b` → `Qwen3-ASR 0.6B`, `unsloth/Spark-TTS-0.5B` → `Spark-TTS 0.5B`.
 */
function audioFriendlyName(entry: UnslothModelEntry): string {
  if (entry.display_name) return entry.display_name;
  const [owner, ...rest] = entry.id.split('/');
  const repo = rest.length > 0 ? rest.join('/') : (owner ?? '');
  return repo
    .replace(/-(\d+(?:\.\d+)?)b$/i, ' $1B')
    .replace(/(^|[-\s])qwen(\d)/i, (_m, sep: string, digit: string) => `${sep}Qwen${digit}`)
    .replace(
      /(^|[-\s])(asr|tts|llm|vlm|gguf|fp8)\b/gi,
      (_m, sep: string, word: string) => `${sep}${word.toUpperCase()}`,
    );
}

export class UnslothAdapter
  extends BaseRuntimeAdapter
  implements TextAdapter, ImageAdapter, VideoAdapter, SttAdapter, TtsAdapter
{
  readonly type = 'unsloth' as const;
  private _apiKey: string;

  constructor(endpoint: string = DEFAULT_UNSLOTH_ENDPOINT, apiKey: string = '') {
    // A trailing slash would double up in `${endpoint}${path}`.
    super(endpoint.replace(/\/+$/, ''));
    this._apiKey = apiKey.trim();
  }

  getSupportedModalities(): Modality[] {
    return ['text', 'image', 'video', 'audio'];
  }

  async connect(): Promise<boolean> {
    try {
      const response = await fetch(`${this._endpoint}/v1/models`, {
        headers: this.authHeaders(),
      });
      if (response.ok) {
        this._connected = true;
        await this.getModels();
        return true;
      }
    } catch (error) {
      log.error({ err: error }, 'Failed to connect to Unsloth:');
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
      const response = await fetch(`${this._endpoint}/v1/models`, {
        headers: this.authHeaders(),
      });
      if (response.ok) {
        return {
          type: this.type,
          connected: true,
          endpoint: this._endpoint,
          models: await this.getModels(),
        };
      }
    } catch (error) {
      log.error({ err: error }, 'Failed to get Unsloth status:');
    }

    return {
      type: this.type,
      connected: false,
      endpoint: this._endpoint,
      models: [],
    };
  }

  /**
   * What the app currently serves. Text comes from `/v1/models` (every
   * resident/loaded LLM); diffusion image/video models and the STT/TTS entries
   * come from their status endpoints (each engine serves one resident model).
   */
  async getModels(): Promise<Model[]> {
    const [textModels, imageModels, videoModels, audioModels] = await Promise.all([
      this.fetchTextModels().catch((): TextModel[] => []),
      this.fetchImageModels().catch((): ImageModel[] => []),
      this.fetchVideoModels().catch((): VideoModel[] => []),
      this.fetchAudioModels().catch((): AudioModel[] => []),
    ]);

    this._models = [...textModels, ...imageModels, ...videoModels, ...audioModels];
    return this._models;
  }

  /**
   * Chat LLMs as advertised by `/v1/models`. Media models (audio/image/video)
   * also appear in that list but carry a `task`; they are routed to their own
   * modality below, so they are filtered out here instead of being misreported
   * as text models.
   */
  private async fetchTextModels(): Promise<TextModel[]> {
    const response = await this.requestJson<UnslothModelListResponse>('/v1/models');
    return (response.data ?? [])
      .filter((entry) => !isMediaTask(entry.task))
      .map((entry): TextModel => ({
        id: entry.id,
        name: entry.display_name ?? entry.id,
        modality: 'text',
        status: 'loaded',
        runtime: 'unsloth',
        supportsStreaming: true,
        metadata: {
          ownedBy: entry.owned_by,
        },
      }));
  }

  private async fetchImageModels(): Promise<ImageModel[]> {
    const status = await this.requestJson<UnslothDiffusionStatus>('/api/inference/images/status');
    if (!status.loaded || !status.repo_id) return [];

    return [
      {
        id: status.repo_id,
        name: this.friendlyName(status.repo_id),
        modality: 'image',
        status: 'loaded',
        runtime: 'unsloth',
        defaultWidth: 1024,
        defaultHeight: 1024,
        maxBatchSize: 32,
        metadata: {
          family: status.family,
          baseRepo: status.base_repo,
          modelKind: status.model_kind,
          ggufFilename: status.gguf_filename,
          device: status.device,
          dtype: status.dtype,
        },
      },
    ];
  }

  /**
   * Video models the app can serve.
   *
   * The OpenAI-compatible `/v1/models` list is the authoritative source: video
   * entries carry a `task` (`text-to-video` / `image-to-video`) and a `loaded`
   * flag, and it reports exactly the models the user downloaded. When the list
   * advertises no video models (older Unsloth builds), fall back to the video
   * status endpoint's single resident entry so the panel still offers one.
   */
  private async fetchVideoModels(): Promise<VideoModel[]> {
    const fromCatalog = await this.fetchVideoModelsFromCatalog().catch((): VideoModel[] => []);
    if (fromCatalog.length > 0) return fromCatalog;
    return this.fetchVideoModelsFromStatus();
  }

  /** Video models derived from `/v1/models` task tags (see {@link fetchVideoModels}). */
  private async fetchVideoModelsFromCatalog(): Promise<VideoModel[]> {
    const response = await this.requestJson<UnslothModelListResponse>('/v1/models');
    const videos: VideoModel[] = [];
    for (const entry of response.data ?? []) {
      if (entry.task !== 'text-to-video' && entry.task !== 'image-to-video') continue;
      videos.push({
        id: entry.id,
        name: entry.display_name ?? this.friendlyName(entry.id),
        modality: 'video',
        status: entry.loaded ? 'loaded' : 'unloaded',
        runtime: 'unsloth',
        metadata: {
          quant: entry.quant,
          task: entry.task,
        },
      });
    }
    return videos;
  }

  /** Legacy fallback: the video status endpoint's single resident entry. */
  private async fetchVideoModelsFromStatus(): Promise<VideoModel[]> {
    const status = await this.requestJson<UnslothVideoStatus>('/api/inference/video/status');
    if (!status.loaded || !status.repo_id) return [];

    return [
      {
        id: status.repo_id,
        name: this.friendlyName(status.repo_id),
        modality: 'video',
        status: 'loaded',
        runtime: 'unsloth',
        metadata: {
          family: status.family,
          modelKind: status.model_kind,
          ggufFilename: status.gguf_filename,
          device: status.device,
        },
      },
    ];
  }

  /**
   * STT and TTS models the app can serve.
   *
   * The OpenAI-compatible `/v1/models` list is the authoritative source: audio
   * entries carry a `task` (`automatic-speech-recognition` for STT,
   * `text-to-speech` for TTS) and a `loaded` flag, and it reports exactly the
   * models the user downloaded (e.g. `qwen3-asr-0.6b`, `unsloth/Spark-TTS-0.5B`).
   * TTS models *only* surface here — Unsloth has no TTS status endpoint.
   *
   * When the list advertises no audio models (older Unsloth builds), fall back
   * to the STT status endpoint's single synthesized entry so the panel still
   * offers something to select.
   */
  private async fetchAudioModels(): Promise<AudioModel[]> {
    const fromCatalog = await this.fetchAudioModelsFromCatalog().catch((): AudioModel[] => []);
    if (fromCatalog.length > 0) return fromCatalog;
    return this.fetchAudioModelsFromSttStatus();
  }

  /** Audio models derived from `/v1/models` task tags (see {@link fetchAudioModels}). */
  private async fetchAudioModelsFromCatalog(): Promise<AudioModel[]> {
    const response = await this.requestJson<UnslothModelListResponse>('/v1/models');
    const audio: AudioModel[] = [];
    for (const entry of response.data ?? []) {
      const type =
        entry.task === 'automatic-speech-recognition' ? 'stt' : entry.task === 'text-to-speech' ? 'tts' : null;
      if (!type) continue;
      audio.push({
        id: entry.id,
        name: audioFriendlyName(entry),
        modality: 'audio',
        type,
        status: entry.loaded ? 'loaded' : 'unloaded',
        runtime: 'unsloth',
        metadata: {
          quant: entry.quant,
          task: entry.task,
        },
      });
    }
    return audio;
  }

  /** Legacy fallback: the STT status endpoint's single whisper/resident entry. */
  private async fetchAudioModelsFromSttStatus(): Promise<AudioModel[]> {
    const status = await this.requestJson<UnslothSttStatus>('/api/inference/audio/stt/status');
    const sttId = status.loaded_model || status.default_model || 'whisper-1';

    return [
      {
        id: sttId,
        name: sttId,
        modality: 'audio',
        type: 'stt',
        status: status.loaded_model ? 'loaded' : 'unloaded',
        runtime: 'unsloth',
        metadata: {
          available: status.available,
          loading: status.loading,
          models: status.models,
        },
      },
      // Local TTS runs on whichever speech model the app has resident; the
      // speech endpoint serves it when no model is named.
      {
        id: 'default',
        name: 'Unsloth TTS (resident model)',
        modality: 'audio',
        type: 'tts',
        status: 'loaded',
        runtime: 'unsloth',
      },
    ];
  }

  /**
   * Unsloth manages loading itself. Text/audio models are resident and need
   * no action; diffusion image/video models are loaded through the app's own
   * load routes (GGUF vs pipeline is auto-detected server-side).
   */
  async loadModel(modelId: string): Promise<boolean> {
    const model = (await this.getModels()).find((entry) => entry.id === modelId);
    if (!model) return false;
    if (model.modality === 'text' || model.modality === 'audio') return true;

    const path = model.modality === 'image' ? '/api/inference/images/load' : '/api/inference/video/load';
    try {
      this.emitModelStatus({ runtime: this.type, modelId, state: 'loading' });
      const body: Record<string, unknown> = { model_path: modelId };
      const gguf = model.metadata?.ggufFilename;
      if (typeof gguf === 'string' && gguf) body.gguf_filename = gguf;
      await this.requestJson(path, { method: 'POST', body: JSON.stringify(body) });
      model.status = 'loaded';
      this.emitModelStatus({ runtime: this.type, modelId, state: 'loaded' });
      return true;
    } catch (error) {
      log.error({ err: error }, `Failed to load Unsloth model ${modelId}:`);
      this.emitModelStatus({
        runtime: this.type,
        modelId,
        state: 'error',
        message: error instanceof Error ? error.message : 'Load failed',
      });
      return false;
    }
  }

  async unloadModel(modelId: string): Promise<boolean> {
    const model = (await this.getModels()).find((entry) => entry.id === modelId);
    if (!model) return false;
    if (model.modality === 'text' || model.modality === 'audio') return true;

    const path = model.modality === 'image' ? '/api/inference/images/unload' : '/api/inference/video/unload';
    try {
      await this.requestJson(path, { method: 'POST' });
      model.status = 'unloaded';
      this.emitModelStatus({ runtime: this.type, modelId, state: 'unloaded' });
      return true;
    } catch (error) {
      log.error({ err: error }, `Failed to unload Unsloth model ${modelId}:`);
      return false;
    }
  }

  // ── Text ─────────────────────────────────────────────────────────────

  async chat(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    onUsage?: UsageListener,
  ): Promise<string> {
    return this.chatCompletion(
      modelId,
      messages.map((message) => ({ role: message.role, content: message.content })),
      params,
      onToken,
      onUsage,
    );
  }

  async complete(
    modelId: string,
    prompt: string,
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    onUsage?: UsageListener,
  ): Promise<string> {
    return this.chatCompletion(modelId, [{ role: 'user', content: prompt }], params, onToken, onUsage);
  }

  /**
   * One tool round against Unsloth's `/v1/chat/completions`.
   *
   * Its chat surface *is* OpenAI-shaped (`/v1/models`, `/v1/chat/completions`, `choices[0].message`), which
   * is why this adapter could join the loop without a protocol of its own — the sprint made this step
   * conditional on verifying that, and `unsloth.test.ts` is where the verification lives.
   *
   * The body keeps this adapter's sampling knobs (`top_k`, `min_p`, `repetition_penalty`), because the
   * panel's Unsloth-specific controls have to reach the model on a tool round too — otherwise a skill would
   * run at different settings from the chat that asked for it.
   */
  async chatCompleteRound(
    modelId: string,
    messages: ToolRoundMessage[],
    params: TextGenerationParams,
    tools?: unknown[],
    signal?: AbortSignal,
    _onToken?: (token: string) => void,
  ): Promise<ToolRoundResult> {
    const body: Record<string, unknown> = {
      model: modelId,
      messages: openAiToolMessages(messages),
      stream: false,
      temperature: params.temperature,
      top_p: params.topP,
      top_k: params.topK,
      min_p: params.minP,
      repetition_penalty: params.repeatPenalty,
      max_tokens: params.maxTokens,
      seed: params.seed,
      stop: params.stop,
    };
    if (tools && tools.length > 0) body.tools = tools;

    return openAiToolRound(
      {
        // `_endpoint` is the bare host; every path this adapter speaks is under `/v1`.
        baseUrl: `${this._endpoint}/v1`,
        label: 'Unsloth',
        headers: (json = true) => ({
          ...(json ? { 'Content-Type': 'application/json' } : {}),
          ...this.authHeaders(),
        }),
      },
      body,
      signal,
    );
  }

  /**
   * OpenAI-compatible chat call. llama.cpp's server accepts the extra
   * `top_k`/`min_p`/`repetition_penalty` sampling fields, which is how the
   * panel's Unsloth-specific controls reach the resident model.
   */
  private async chatCompletion(
    modelId: string,
    messages: Array<{ role: string; content: string }>,
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    onUsage?: UsageListener,
  ): Promise<string> {
    const body = {
      model: modelId,
      messages,
      stream: Boolean(onToken),
      temperature: params.temperature,
      top_p: params.topP,
      top_k: params.topK,
      min_p: params.minP,
      repetition_penalty: params.repeatPenalty,
      max_tokens: params.maxTokens,
      seed: params.seed,
      stop: params.stop,
    };

    const response = await fetch(`${this._endpoint}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...this.authHeaders() },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(await this.failureMessage(response, 'chat completion'));
    }

    if (!onToken) {
      const data = (await response.json()) as UnslothChatChunk;
      const usage = usageFromUnsloth(data);
      if (usage) onUsage?.(usage);
      return data.choices?.[0]?.message?.content ?? '';
    }
    return this.consumeSse(response, onToken, onUsage);
  }

  /** Reads the OpenAI-style SSE stream, yielding content deltas as they arrive. */
  private async consumeSse(
    response: Response,
    onToken: (token: string) => void,
    onUsage?: UsageListener,
  ): Promise<string> {
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Unsloth returned no response body');

    const decoder = new TextDecoder();
    let buffer = '';
    let content = '';
    let usage: GenerationTokenUsage | undefined;

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') {
          if (usage) onUsage?.(usage);
          return content;
        }
        try {
          const chunk = JSON.parse(payload) as UnslothChatChunk;
          const reported = usageFromUnsloth(chunk);
          if (reported) usage = reported;
          const delta = chunk.choices?.[0]?.delta?.content ?? chunk.choices?.[0]?.message?.content;
          if (delta) {
            content += delta;
            onToken(delta);
          }
        } catch {
          // Skip malformed frames — the stream stays readable.
        }
      }
    }

    if (usage) onUsage?.(usage);
    return content;
  }

  // ── Image (diffusion) ────────────────────────────────────────────────

  async textToImage(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    params: ImageGenerationParams,
  ): Promise<{ images: string[]; seeds: number[] }> {
    return this.generateImages(modelId, { prompt, negativePrompt, params, initImage: null });
  }

  async imageToImage(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    referenceImage: string,
    params: ImageGenerationParams,
  ): Promise<{ images: string[]; seeds: number[] }> {
    return this.generateImages(modelId, {
      prompt,
      negativePrompt,
      params,
      initImage: referenceImage,
    });
  }

  /**
   * Runs the diffusion engine and archives the gallery PNGs into the Studio
   * outputs directory (the gallery URL itself needs the bearer key, which the
   * persistence helper only sends through the injected fetch).
   */
  private async generateImages(
    modelId: string,
    args: {
      prompt: string;
      negativePrompt: string | null;
      params: ImageGenerationParams;
      initImage: string | null;
    },
  ): Promise<{ images: string[]; seeds: number[] }> {
    await this.assertResidentModel('image', modelId);
    const seed = args.params.seed ?? Math.floor(Math.random() * 2147483647);

    const body: Record<string, unknown> = {
      prompt: args.prompt,
      negative_prompt: args.negativePrompt ?? undefined,
      width: args.params.width,
      height: args.params.height,
      steps: args.params.steps,
      guidance: args.params.cfgScale,
      seed,
      batch_size: args.params.batchSize,
    };
    if (args.initImage) {
      body.init_image = args.initImage;
      body.workflow = 'edit';
      body.strength = args.params.strength ?? args.params.denoisingStrength ?? 0.7;
    }

    const response = await this.requestJson<UnslothImageGenerateResponse>('/api/inference/images/generate', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    const records = response.images ?? [];
    if (records.length === 0) throw new Error('Unsloth did not return an image');

    // `?filename=` keeps the archived file named after the gallery id — the
    // persistence helper prefers that query param over the URL basename.
    const urls = records.map((record) =>
      this.assetUrl(
        record.url ?? `/api/inference/images/gallery/${encodeURIComponent(record.id)}/file`,
        `unsloth-${record.id}.png`,
      ),
    );
    const images = await persistOutputs('images', urls, { seed, fetchImpl: this.authedFetch });
    return { images, seeds: records.map((record) => record.seed ?? seed) };
  }

  // ── Video (diffusion) ────────────────────────────────────────────────

  async textToVideo(
    modelId: string,
    prompt: string,
    params: VideoGenerationParams,
    negativePrompt: string | null = null,
  ): Promise<{ videoFile: string; duration: number; frames: number }> {
    return this.generateVideo(modelId, { prompt, negativePrompt, params, firstFrame: null });
  }

  async imageToVideo(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    referenceImage: string,
    params: VideoGenerationParams,
  ): Promise<{ videoFile: string; duration: number; frames: number }> {
    return this.generateVideo(modelId, {
      prompt,
      negativePrompt,
      params,
      firstFrame: referenceImage,
    });
  }

  /**
   * Starts a video job and polls until the app hands over the completed
   * gallery record, then archives the clip into the Studio outputs directory.
   */
  private async generateVideo(
    modelId: string,
    args: {
      prompt: string;
      negativePrompt: string | null;
      params: VideoGenerationParams;
      firstFrame: string | null;
    },
  ): Promise<{ videoFile: string; duration: number; frames: number }> {
    await this.assertResidentModel('video', modelId);
    const seed = args.params.seed ?? Math.floor(Math.random() * 2147483647);

    const body: Record<string, unknown> = {
      prompt: args.prompt,
      negative_prompt: args.negativePrompt ?? undefined,
      width: args.params.width,
      height: args.params.height,
      num_frames: args.params.frames,
      fps: args.params.fps,
      steps: args.params.steps,
      guidance: args.params.cfgScale,
      seed,
      first_frame: args.firstFrame ?? undefined,
    };

    await this.requestJson<{ status?: string }>('/api/inference/video/generate', {
      method: 'POST',
      body: JSON.stringify(body),
    });

    const record = await this.waitForVideo(seed);
    const frames = record.num_frames ?? args.params.frames ?? 0;
    const fps = record.fps ?? args.params.fps ?? 24;
    const urls = [
      this.assetUrl(
        record.url ?? `/api/inference/video/gallery/${encodeURIComponent(record.id)}/file`,
        `unsloth-${record.id}.mp4`,
      ),
    ];
    const [videoFile] = await persistOutputs('videos', urls, { seed, fetchImpl: this.authedFetch });
    if (!videoFile) throw new Error('Unsloth did not return a video');

    return {
      videoFile,
      duration: record.duration_s ?? (fps > 0 ? frames / fps : 0),
      frames,
    };
  }

  /**
   * Polls the (single-job) progress route until it reports the record for
   * *this* run. A stale completed record from an earlier run is ignored by
   * requiring either a matching seed or an `active` phase seen since the poll
   * started.
   */
  private async waitForVideo(seed: number, maxAttempts: number = 1800): Promise<UnslothGalleryVideo> {
    let sawActive = false;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const progress = await this.requestJson<UnslothVideoGenerateProgress>('/api/inference/video/generate-progress');
      if (progress.active) sawActive = true;

      const video = progress.video;
      if (video?.id) {
        if (progress.phase === 'completed' && (sawActive || video.seed === seed)) return video;
        if (video.seed === seed) return video;
      }
      if (progress.phase === 'failed') {
        throw new Error(progress.error || 'Unsloth video generation failed');
      }

      await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    throw new Error('Unsloth video job timed out');
  }

  // ── Audio (STT / TTS) ────────────────────────────────────────────────

  async transcribe(
    modelId: string,
    audioFile: string,
    params: AudioParams,
  ): Promise<{ text: string; duration: number }> {
    const { blob, filename } = await this.toAudioBlob(audioFile);

    const form = new FormData();
    form.append('file', blob, filename);
    if (modelId && modelId !== 'default') form.append('model', modelId);
    if (params.language && params.language !== 'auto') form.append('language', params.language);
    form.append('response_format', 'json');

    const response = await fetch(`${this._endpoint}/v1/audio/transcriptions`, {
      method: 'POST',
      // No Content-Type header: fetch adds the multipart boundary itself.
      headers: this.authHeaders(),
      body: form,
    });
    if (!response.ok) {
      throw new Error(await this.failureMessage(response, 'transcription'));
    }

    const data = (await response.json()) as { text?: string };
    return { text: data.text ?? '', duration: 0 };
  }

  /**
   * Local Unsloth TTS returns WAV bytes from the OpenAI-compatible speech
   * route (voice/speed are ignored server-side). The clip is archived into
   * the Studio outputs directory so the panel and Storage panel get a durable
   * URL instead of a data blob.
   */
  async synthesize(
    modelId: string,
    text: string,
    _params: AudioParams,
  ): Promise<{ audioFile: string; duration: number }> {
    const body: Record<string, unknown> = {
      input: text,
      response_format: 'wav',
    };
    if (modelId && modelId !== 'default') body.model = modelId;

    const response = await fetch(`${this._endpoint}/v1/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...this.authHeaders() },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(await this.failureMessage(response, 'speech synthesis'));
    }

    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length === 0) throw new Error('Unsloth returned empty audio');

    return {
      audioFile: persistOutputBytes('audio', bytes, { filename: 'unsloth-speech' }),
      duration: 0,
    };
  }

  /** Normalises a data URL / http URL / bare base64 payload into an upload blob. */
  private async toAudioBlob(audioFile: string): Promise<{ blob: Blob; filename: string }> {
    if (audioFile.startsWith('data:')) {
      const commaIndex = audioFile.indexOf(',');
      if (commaIndex === -1) throw new Error('Invalid audio data URL');
      const meta = audioFile.slice(5, commaIndex);
      const mime = meta.split(';')[0] || 'audio/wav';
      const payload = audioFile.slice(commaIndex + 1);
      const buffer = meta.includes('base64')
        ? Buffer.from(payload, 'base64')
        : Buffer.from(decodeURIComponent(payload), 'utf-8');
      return {
        blob: new Blob([buffer], { type: mime }),
        filename: `audio${this.extensionForMime(mime)}`,
      };
    }

    if (audioFile.startsWith('http')) {
      const response = await fetch(audioFile);
      if (!response.ok) throw new Error(`Failed to fetch audio (HTTP ${response.status})`);
      const mime = response.headers.get('content-type') ?? 'audio/wav';
      const buffer = Buffer.from(await response.arrayBuffer());
      return {
        blob: new Blob([buffer], { type: mime }),
        filename: `audio${this.extensionForMime(mime)}`,
      };
    }

    return {
      blob: new Blob([Buffer.from(audioFile, 'base64')], { type: 'audio/wav' }),
      filename: 'audio.wav',
    };
  }

  private extensionForMime(mime: string): string {
    if (mime.includes('mpeg')) return '.mp3';
    if (mime.includes('ogg')) return '.ogg';
    if (mime.includes('flac')) return '.flac';
    if (mime.includes('mp4') || mime.includes('m4a')) return '.m4a';
    if (mime.includes('webm')) return '.webm';
    return '.wav';
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  /** Bearer header when a key is configured (keyless installs need none). */
  private authHeaders(): Record<string, string> {
    return this._apiKey ? { Authorization: `Bearer ${this._apiKey}` } : {};
  }

  /** fetch wrapper carrying the bearer header (used for gallery downloads). */
  private authedFetch: typeof fetch = (input, init) =>
    fetch(input, {
      ...init,
      headers: { ...(init?.headers ?? {}), ...this.authHeaders() },
    });

  private async requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetch(`${this._endpoint}${path}`, {
      ...init,
      headers: {
        ...(typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
        ...this.authHeaders(),
        ...(init.headers ?? {}),
      },
    });
    if (!response.ok) {
      throw new Error(await this.failureMessage(response, path));
    }
    return (await response.json()) as T;
  }

  private async failureMessage(response: Response, context: string): Promise<string> {
    let detail = '';
    try {
      detail = (await response.text()).slice(0, 300);
    } catch {
      // Body already consumed or unreadable — the status alone still helps.
    }
    return `Unsloth ${context} failed: HTTP ${response.status}${detail ? ` — ${detail}` : ''}`;
  }

  /** Absolute URL for a gallery path, tagged with `?filename=` for archiving. */
  private assetUrl(pathOrUrl: string, filename: string): string {
    const absolute = pathOrUrl.startsWith('http') ? pathOrUrl : `${this._endpoint}${pathOrUrl}`;
    const separator = absolute.includes('?') ? '&' : '?';
    return `${absolute}${separator}filename=${encodeURIComponent(filename)}`;
  }

  /** `unsloth/Qwen-Image-2.1-GGUF` → `Qwen-Image-2.1 (GGUF)`. */
  private friendlyName(repoId: string): string {
    const [owner, ...rest] = repoId.split('/');
    const repo = rest.length > 0 ? rest.join('/') : (owner ?? '');
    return repo.replace(/-GGUF$/i, ' (GGUF)');
  }

  /**
   * Diffusion engines serve exactly one resident model, so a panel selection
   * that doesn't match it is refused with an actionable message instead of
   * silently generating with the wrong weights.
   */
  private async assertResidentModel(modality: 'image' | 'video', modelId: string): Promise<void> {
    const models = await this.getModels();
    const match = models.find((entry) => entry.modality === modality);
    if (!match) {
      throw new Error(`Unsloth has no ${modality} model loaded — load one in Unsloth first.`);
    }
    if (match.id !== modelId) {
      throw new Error(
        `Unsloth has ${match.id} loaded, not ${modelId}. Load ${modelId} in Unsloth (or pick ${match.id}).`,
      );
    }
  }
}
