import { z } from 'zod';
import type { CloudProvider } from '../types/modality.js';

/**
 * Shared primitives for the API-boundary schemas.
 *
 * **Why `looseObject` everywhere.** The old routes stored whatever the client
 * sent (`{ ...req.body, id, … }`), so a strict object that strips unknown keys
 * would silently *drop* data — for example the audio tests send
 * `params: { speed, outputFormat, device }` and `device` is not part of
 * `AudioParams`. `z.looseObject` validates the fields we know about and passes
 * everything else through untouched, so validation adds safety without changing
 * what gets stored.
 */

/** Non-empty identifier. */
export const idSchema = z.string().min(1);

/** ISO-8601 timestamp string. */
export const isoDateSchema = z.string().min(1);

export const modalitySchema = z.enum(['text', 'image', 'audio', 'video', '3d']);

export const runtimeTypeSchema = z.enum([
  'llama-cpp',
  'ollama',
  'transformers',
  'comfyui',
  'unsloth',
  'qwen3-asr',
  'qwen3-tts',
]);

/**
 * Every cloud provider id.
 *
 * A `Record<CloudProvider, true>` rather than the plain `z.enum([...])` this used to be: that
 * list was a second, silently-drifting copy of the catalogue, and it had already fallen three
 * behind — `opencode`, `opencode-go` and `cline` were rejected with a 400 before the route could
 * see them. Typed as a record, a provider added to the union but not listed here is a compile
 * error, and an id listed that is not in the union is one too.
 */
const CLOUD_PROVIDER_IDS = {
  openai: true,
  anthropic: true,
  deepseek: true,
  'stability-ai': true,
  elevenlabs: true,
  replicate: true,
  'fal-ai': true,
  'together-ai': true,
  openrouter: true,
  opencode: true,
  'opencode-go': true,
  cline: true,
} satisfies Record<CloudProvider, true>;

export const cloudProviderSchema = z.enum(Object.keys(CLOUD_PROVIDER_IDS) as [CloudProvider, ...CloudProvider[]]);

/**
 * A provider id: a local runtime *or* a cloud provider.
 *
 * Kept permissive (rather than runtime-only) so a request naming a cloud
 * provider is not rejected by validation before the routing layer can decide
 * whether that modality supports cloud yet.
 */
export const providerIdSchema = z.union([runtimeTypeSchema, cloudProviderSchema]);

/** A base64 payload, with or without a `data:` prefix. */
export const audioDataSchema = z.string().min(1);

/** Non-empty text to synthesize or transcribe. */
export const textSchema = z.string().min(1);

/** Generation params: known fields stay typed, extras pass through. */
export const textParamsSchema = z.looseObject({
  temperature: z.number().optional(),
  topP: z.number().optional(),
  topK: z.number().optional(),
  repeatPenalty: z.number().optional(),
  maxTokens: z.number().optional(),
  seed: z.number().optional(),
  stop: z.array(z.string()).optional(),
  /** Chat memory configuration (`{ enabled, mode, windowSize, … }`). */
  memory: z.unknown().optional(),
});

export const imageParamsSchema = z.looseObject({
  steps: z.number().optional(),
  cfgScale: z.number().optional(),
  sampler: z.string().optional(),
  scheduler: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  batchSize: z.number().optional(),
  seed: z.number().optional(),
  workflowId: z.string().optional(),
});

export const videoParamsSchema = z.looseObject({
  steps: z.number().optional(),
  cfgScale: z.number().optional(),
  sampler: z.string().optional(),
  scheduler: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  frames: z.number().optional(),
  fps: z.number().optional(),
  seed: z.number().optional(),
  workflowId: z.string().optional(),
});

export const model3DParamsSchema = z.looseObject({
  steps: z.number().optional(),
  cfgScale: z.number().optional(),
  seed: z.number().optional(),
  format: z.enum(['glb', 'obj', 'ply', 'stl', 'splat']).optional(),
  textureResolution: z.number().optional(),
  batchSize: z.number().optional(),
  guidanceScale: z.number().optional(),
  octreeResolution: z.number().optional(),
  meshThreshold: z.number().optional(),
  denoisingStrength: z.number().optional(),
  workflowId: z.string().optional(),
});

export const audioParamsSchema = z.looseObject({
  language: z.string().optional(),
  speed: z.number().optional(),
  pitch: z.number().optional(),
  outputFormat: z.enum(['mp3', 'wav', 'ogg']).optional(),
  translate: z.boolean().optional(),
  /** Execution provider override (e.g. `gpu`), passed through to the adapter. */
  device: z.string().optional(),
  /**
   * Voice to speak with, for models that have voice packs (Kokoro's
   * `voices/<name>.bin`). An engine with no voices ignores it.
   */
  voice: z.string().optional(),
});
