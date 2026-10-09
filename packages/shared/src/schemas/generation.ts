import { z } from 'zod';
import {
  audioDataSchema,
  audioParamsSchema,
  idSchema,
  imageParamsSchema,
  model3DParamsSchema,
  providerIdSchema,
  textParamsSchema,
  textSchema,
  videoParamsSchema,
} from './common.js';

/**
 * Request-body schemas for the generation routes.
 *
 * These replace `req.body as { … }` casts, which type-checked a shape the server
 * never actually verified: a missing `prompt` or a stringified `steps` produced a
 * 500 from deep inside an adapter instead of a 400 naming the field.
 *
 * Every schema is a `looseObject` so extra fields the UI sends keep flowing
 * through (see the note in `common.ts`).
 */

// ── Text ──

export const textChatRequestSchema = z.looseObject({
  modelId: idSchema,
  messages: z
    .array(
      z.looseObject({
        role: z.string().min(1),
        /** String, or an array of content parts for multimodal messages. */
        content: z.unknown(),
      }),
    )
    .min(1),
  params: textParamsSchema.optional(),
  /** Provider that owns `modelId` (local runtime or cloud provider). */
  provider: providerIdSchema.optional(),
});

export const textCompleteRequestSchema = z.looseObject({
  modelId: idSchema,
  prompt: textSchema,
  params: textParamsSchema.optional(),
  provider: providerIdSchema.optional(),
});

// ── Image ──

export const imageTextToImageRequestSchema = z.looseObject({
  modelId: idSchema,
  prompt: textSchema,
  negativePrompt: z.string().nullish(),
  params: imageParamsSchema.optional(),
  runtime: providerIdSchema.optional(),
});

export const imageImageToImageRequestSchema = imageTextToImageRequestSchema.extend({
  referenceImage: z.string().min(1),
});

// ── Video ──

export const videoTextToVideoRequestSchema = z.looseObject({
  modelId: idSchema,
  prompt: textSchema,
  negativePrompt: z.string().nullish(),
  params: videoParamsSchema.optional(),
  runtime: providerIdSchema.optional(),
});

export const videoImageToVideoRequestSchema = videoTextToVideoRequestSchema.extend({
  referenceImage: z.string().min(1),
});

// ── 3D ──

export const model3DTextTo3DRequestSchema = z.looseObject({
  modelId: idSchema,
  prompt: textSchema,
  negativePrompt: z.string().nullish(),
  params: model3DParamsSchema.optional(),
  runtime: providerIdSchema.optional(),
});

export const model3DImageTo3DRequestSchema = model3DTextTo3DRequestSchema.extend({
  referenceImage: z.string().min(1),
});

// ── Audio ──

export const audioTranscribeRequestSchema = z.looseObject({
  modelId: idSchema.optional(),
  audioData: audioDataSchema,
  params: audioParamsSchema.optional(),
  runtime: providerIdSchema.optional(),
});

export const audioSynthesizeRequestSchema = z.looseObject({
  modelId: idSchema.optional(),
  text: textSchema,
  params: audioParamsSchema.optional(),
  runtime: providerIdSchema.optional(),
});

/**
 * Legacy `POST /api/stt`. Accepts several historical field spellings
 * (`model`/`modelId`, `file`/`audio`/`audioData`); the route's own "no audio data
 * provided" check still owns the missing-payload case so its message is kept.
 */
export const legacySttRequestSchema = z.looseObject({
  model: idSchema.optional(),
  modelId: idSchema.optional(),
  file: z.string().optional(),
  audio: z.string().optional(),
  audioData: z.string().optional(),
  language: z.string().optional(),
});

export const legacyTtsRequestSchema = z.looseObject({
  text: textSchema,
  model: idSchema.optional(),
  modelId: idSchema.optional(),
  speed: z.number().optional(),
});

// ── Saved ComfyUI workflow import ──

export const comfyWorkflowImportRequestSchema = z.looseObject({
  name: z.string().optional(),
  /** The ComfyUI workflow JSON (API or UI format); validated by the library. */
  workflow: z.unknown(),
});

// ── Generic Studio response ──

export const studioResponseRequestSchema = z.looseObject({
  model: idSchema,
  input: z.unknown(),
  providerOptions: z.unknown().optional(),
  modality: z.string().optional(),
});
