import { describe, expect, it } from 'vitest';
import type { Model, RuntimeType } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import {
  resolveImageModel,
  resolveModel,
  resolveSttModel,
  resolveTextModel,
  resolveTtsModel,
} from './modelResolver.js';

/**
 * Model resolution — the one place that decides which adapter serves a request.
 *
 * Every caller used to have its own version, and the workflow runner's was the worst: it cast
 * whatever `findModel` returned straight to the modality's adapter and hardcoded runtime ids, so
 * a node whose model lived on another runtime silently skipped.
 *
 * The property worth pinning is the **strict** check: a model that does not advertise the
 * modality, or whose adapter does not claim it, is not usable — because the alternative is a
 * request that reaches an adapter which cannot answer it, which reads as a runtime fault.
 */

/** A model row with only the fields resolution looks at. */
function model(overrides: Partial<Model> & { id: string; modality: Model['modality'] }): Model {
  return {
    name: overrides.id,
    runtime: 'ollama',
    status: 'unloaded',
    ...overrides,
  } as Model;
}

/** One adapter: its type, the modalities it claims, and the models it lists. */
function adapter(type: RuntimeType, supported: Model['modality'][], models: Model[]) {
  return {
    type,
    getSupportedModalities: () => supported,
    getModels: async () => models,
  };
}

/** A registry over a fixed adapter list, with `findModel` searching them in order. */
function registry(adapters: ReturnType<typeof adapter>[]): AdapterRegistry {
  return {
    getAll: () => adapters,
    findModel: async (modelId: string, runtime?: RuntimeType) => {
      for (const candidate of adapters) {
        if (runtime && candidate.type !== runtime) continue;
        const found = (await candidate.getModels()).find((entry) => entry.id === modelId);
        if (found) return { adapter: candidate, model: found };
      }
      return undefined;
    },
  } as unknown as AdapterRegistry;
}

describe('resolveModel', () => {
  it('returns the model and the adapter that serves it', async () => {
    const local = adapter('llama-cpp', ['text'], [model({ id: 'gemma', modality: 'text', runtime: 'llama-cpp' })]);

    const resolved = await resolveTextModel(registry([local]), 'gemma');

    expect(resolved?.model.id).toBe('gemma');
    expect(resolved?.adapter.type).toBe('llama-cpp');
  });

  it('refuses a model that does not advertise the modality asked for', async () => {
    // The model says image, the caller asked for text: unusable, not "close enough".
    const runtime = adapter('comfyui', ['image', 'text'], [model({ id: 'flux', modality: 'image' })]);

    expect(await resolveTextModel(registry([runtime]), 'flux')).toBeUndefined();
  });

  it('refuses a model whose adapter does not claim the modality', async () => {
    // The row claims text but the adapter serves only images — a stale or hand-edited row.
    const runtime = adapter('comfyui', ['image'], [model({ id: 'ghost', modality: 'text' })]);

    expect(await resolveTextModel(registry([runtime]), 'ghost')).toBeUndefined();
  });

  it('refuses an id nothing serves', async () => {
    expect(await resolveTextModel(registry([]), 'nope')).toBeUndefined();
  });

  it('narrows the id lookup to the named runtime', async () => {
    const first = adapter('ollama', ['text'], [model({ id: 'shared', modality: 'text', runtime: 'ollama' })]);
    const second = adapter('unsloth', ['text'], [model({ id: 'shared', modality: 'text', runtime: 'unsloth' })]);

    const resolved = await resolveTextModel(registry([first, second]), 'shared', 'unsloth');

    expect(resolved?.adapter.type).toBe('unsloth');
  });

  it('takes the first capable model in registry order when no id is given', async () => {
    // Registry order is the local-first policy: the built-in engine is asked before a wrapper.
    const wrapper = adapter('ollama', ['text'], [model({ id: 'remote', modality: 'text' })]);
    const builtIn = adapter('llama-cpp', ['text'], [model({ id: 'local', modality: 'text', runtime: 'llama-cpp' })]);

    const resolved = await resolveTextModel(registry([builtIn, wrapper]));

    expect(resolved?.model.id).toBe('local');
  });

  it('skips adapters that do not serve the modality, and models that do not fit', async () => {
    const wrongModality = adapter('comfyui', ['image'], [model({ id: 'flux', modality: 'image' })]);
    const rightModality = adapter('ollama', ['text'], [model({ id: 'chat', modality: 'text' })]);

    const resolved = await resolveTextModel(registry([wrongModality, rightModality]));

    expect(resolved?.model.id).toBe('chat');
  });

  it('returns undefined when nothing can serve the modality', async () => {
    const imagesOnly = adapter('comfyui', ['image'], [model({ id: 'flux', modality: 'image' })]);

    expect(await resolveImageModel(registry([imagesOnly]), 'missing')).toBeUndefined();
    expect(await resolveTextModel(registry([imagesOnly]))).toBeUndefined();
  });

  it('distinguishes audio stt from tts by the model type', async () => {
    const stt = model({ id: 'whisper', modality: 'audio', type: 'stt' });
    const tts = model({ id: 'kokoro', modality: 'audio', type: 'tts' });
    const audio = adapter('transformers', ['audio'], [stt, tts]);
    const container = registry([audio]);

    expect((await resolveSttModel(container))?.model.id).toBe('whisper');
    expect((await resolveTtsModel(container))?.model.id).toBe('kokoro');
    // …and asking for the wrong type of an explicitly named model is a refusal, not a fallback.
    expect(await resolveTtsModel(container, 'whisper')).toBeUndefined();
  });

  it('resolves an image model and a video model through the same rule', async () => {
    const comfy = adapter(
      'comfyui',
      ['image', 'video'],
      [model({ id: 'flux', modality: 'image' }), model({ id: 'wan', modality: 'video' })],
    );
    const container = registry([comfy]);

    expect((await resolveImageModel(container))?.model.id).toBe('flux');
    expect(await resolveModel(container, 'video')).toMatchObject({ model: { id: 'wan' } });
  });
});
