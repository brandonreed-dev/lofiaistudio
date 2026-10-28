import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { CLOUD_PROVIDERS } from '../index.js';
import {
  audioSynthesizeRequestSchema,
  audioTranscribeRequestSchema,
  cloudProviderSchema,
  crudCreateSchema,
  crudUpdateSchema,
  formatIssues,
  imageImageToImageRequestSchema,
  imageTextToImageRequestSchema,
  legacySttRequestSchema,
  legacyTtsRequestSchema,
  providerIdSchema,
  runtimeTypeSchema,
  studioResponseRequestSchema,
  textChatRequestSchema,
  textCompleteRequestSchema,
  videoImageToVideoRequestSchema,
  videoTextToVideoRequestSchema,
} from './index.js';

/**
 * These schemas are the API boundary: the server validates with them instead of
 * casting `req.body`. The tests pin both directions — a well-formed payload must
 * pass untouched (including fields the schema does not model), and a malformed
 * one must fail with a path that names the offending field.
 */
describe('request schemas', () => {
  describe('provider ids', () => {
    it('accepts every provider in the catalogue, so the validator cannot lag it', () => {
      const schema = z.union([runtimeTypeSchema, cloudProviderSchema]);

      for (const id of Object.keys(CLOUD_PROVIDERS)) {
        expect(schema.safeParse(id).success, id).toBe(true);
      }
    });

    it('still refuses an id that is neither a runtime nor a provider', () => {
      expect(providerIdSchema.safeParse('not-a-provider').success).toBe(false);
      expect(providerIdSchema.safeParse('local').success).toBe(false);
    });
  });

  describe('text', () => {
    it('accepts a chat payload and keeps unmodelled fields', () => {
      const parsed = textChatRequestSchema.safeParse({
        modelId: 'llama3',
        messages: [{ role: 'user', content: 'hi' }],
        params: { temperature: 0.5, memory: { enabled: true }, somethingNew: 1 },
        provider: 'ollama',
        requestId: 'abc',
      });

      expect(parsed.success).toBe(true);
      expect(parsed.success && parsed.data.provider).toBe('ollama');
      // Loose object: an unknown top-level field survives validation.
      expect(parsed.success && (parsed.data as Record<string, unknown>).requestId).toBe('abc');
      expect(parsed.success && (parsed.data.params as Record<string, unknown>).somethingNew).toBe(1);
    });

    it('rejects a chat payload with no model or an empty message list', () => {
      expect(textChatRequestSchema.safeParse({ messages: [{ role: 'user', content: 'x' }] }).success).toBe(false);
      expect(textChatRequestSchema.safeParse({ modelId: 'm', messages: [] }).success).toBe(false);
      expect(textChatRequestSchema.safeParse({ modelId: 'm', messages: 'nope' }).success).toBe(false);
    });

    it('rejects an empty prompt for completion', () => {
      const bad = textCompleteRequestSchema.safeParse({ modelId: 'm', prompt: '' });
      expect(bad.success).toBe(false);
      expect(bad.success || formatIssues(bad.error)).toContain('prompt');
    });

    it('rejects a params field of the wrong type', () => {
      const bad = textCompleteRequestSchema.safeParse({
        modelId: 'm',
        prompt: 'hi',
        params: { temperature: 'hot' },
      });
      expect(bad.success).toBe(false);
      expect(bad.success || formatIssues(bad.error)).toContain('params.temperature');
    });
  });

  describe('image / video / 3D', () => {
    it('accepts text-to-image with a null negative prompt', () => {
      const parsed = imageTextToImageRequestSchema.safeParse({
        modelId: 'sdxl',
        prompt: 'a cat',
        negativePrompt: null,
        params: { steps: 20, width: 512 },
        runtime: 'comfyui',
      });
      expect(parsed.success).toBe(true);
    });

    it('requires a reference image for image-to-image and image-to-video', () => {
      expect(imageImageToImageRequestSchema.safeParse({ modelId: 'm', prompt: 'p' }).success).toBe(false);
      expect(videoImageToVideoRequestSchema.safeParse({ modelId: 'm', prompt: 'p' }).success).toBe(false);
      expect(
        imageImageToImageRequestSchema.safeParse({
          modelId: 'm',
          prompt: 'p',
          referenceImage: 'data:image/png;base64,AA',
        }).success,
      ).toBe(true);
    });

    it('rejects a non-numeric generation parameter', () => {
      const bad = videoTextToVideoRequestSchema.safeParse({ modelId: 'm', prompt: 'p', params: { frames: '16' } });
      expect(bad.success).toBe(false);
      expect(bad.success || formatIssues(bad.error)).toContain('params.frames');
    });

    it('rejects an unknown provider id', () => {
      expect(
        imageTextToImageRequestSchema.safeParse({ modelId: 'm', prompt: 'p', runtime: 'not-a-runtime' }).success,
      ).toBe(false);
    });
  });

  describe('audio', () => {
    it('accepts transcribe with only audio data (modelId is optional)', () => {
      expect(audioTranscribeRequestSchema.safeParse({ audioData: 'data:audio/wav;base64,AA' }).success).toBe(true);
    });

    it('requires audio data to transcribe and text to synthesize', () => {
      expect(audioTranscribeRequestSchema.safeParse({ modelId: 'm' }).success).toBe(false);
      expect(audioSynthesizeRequestSchema.safeParse({ modelId: 'm', text: '' }).success).toBe(false);
    });

    it('keeps the device param the adapters rely on', () => {
      const parsed = audioSynthesizeRequestSchema.safeParse({
        text: 'hello',
        params: { speed: 1, outputFormat: 'wav', device: 'gpu' },
      });
      expect(parsed.success).toBe(true);
      expect(parsed.success && (parsed.data.params as Record<string, unknown>).device).toBe('gpu');
    });

    it('rejects an unsupported output format', () => {
      expect(audioSynthesizeRequestSchema.safeParse({ text: 'x', params: { outputFormat: 'flac' } }).success).toBe(
        false,
      );
    });

    it('accepts every historical field spelling on the legacy endpoints', () => {
      for (const field of ['file', 'audio', 'audioData'] as const) {
        expect(legacySttRequestSchema.safeParse({ [field]: 'AAAA' }).success).toBe(true);
      }
      expect(legacySttRequestSchema.safeParse({ model: 'qwen3-asr', audio: 'AAAA', language: 'en' }).success).toBe(
        true,
      );
      expect(legacyTtsRequestSchema.safeParse({ text: 'hi', modelId: 'm', speed: 1.2 }).success).toBe(true);
      expect(legacyTtsRequestSchema.safeParse({ model: 'm' }).success).toBe(false);
    });
  });

  describe('studio responses', () => {
    it('requires a model and input', () => {
      expect(studioResponseRequestSchema.safeParse({ input: 'hi' }).success).toBe(false);
      expect(studioResponseRequestSchema.safeParse({ model: 'm' }).success).toBe(false);
      expect(studioResponseRequestSchema.safeParse({ model: 'm', input: 'hi' }).success).toBe(true);
    });
  });

  describe('crud bodies', () => {
    it('requires a name on create for collections the UI always names', () => {
      expect(crudCreateSchema('agents').safeParse({}).success).toBe(false);
      expect(crudCreateSchema('agents').safeParse({ name: '' }).success).toBe(false);
      expect(crudCreateSchema('agents').safeParse({ name: 'Scout' }).success).toBe(true);
      expect(crudCreateSchema('workflows').safeParse({ name: 'Pipeline' }).success).toBe(true);
      expect(crudCreateSchema('users').safeParse({ name: 'Ada', email: 'a@b.test' }).success).toBe(true);
    });

    it('leaves name optional where no client is known to send one', () => {
      expect(crudCreateSchema('webhooks').safeParse({ url: 'https://example.test' }).success).toBe(true);
    });

    it('rejects a body that is not an object', () => {
      for (const body of [[], null, 'name', 42]) {
        expect(crudCreateSchema('agents').safeParse(body).success).toBe(false);
      }
    });

    it('rejects a non-string id and accepts a partial update', () => {
      expect(crudCreateSchema('agents').safeParse({ id: 7, name: 'x' }).success).toBe(false);
      expect(crudUpdateSchema().safeParse({ description: 'changed' }).success).toBe(true);
      expect(crudUpdateSchema().safeParse({ name: '' }).success).toBe(false);
    });

    it('preserves unknown entity fields', () => {
      const parsed = crudCreateSchema('agents').safeParse({ name: 'A', skillIds: ['s1'], customField: true });
      expect(parsed.success).toBe(true);
      expect(parsed.success && (parsed.data as Record<string, unknown>).customField).toBe(true);
      expect(parsed.success && (parsed.data as Record<string, unknown>).skillIds).toEqual(['s1']);
    });
  });

  describe('formatIssues', () => {
    it('joins field paths with their messages', () => {
      const result = z.looseObject({ a: z.number(), b: z.string() }).safeParse({ a: 'x', b: 1 });
      expect(result.success).toBe(false);
      const message = result.success ? '' : formatIssues(result.error);
      expect(message).toContain('a:');
      expect(message).toContain('b:');
      expect(message).toContain(';');
    });
  });
});
