import type { Model, RuntimeType } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import type { SttAdapter, TtsAdapter, ImageAdapter, TextAdapter, VideoAdapter } from '../../adapters/base.js';

/**
 * Model resolution for the generation routes and the workflow runner.
 *
 * One place decides which adapter serves a request: the registry's id lookup, plus
 * the *strict* checks the generation routes need (the model must advertise the
 * modality and its adapter must claim to serve it), plus the "first capable model"
 * scan used when a request names none.
 *
 * Every caller used to have its own version. The workflow runner's was the worst: it
 * cast whatever `findModel` returned straight to the modality's adapter and hardcoded
 * runtime ids (`ollama`, `comfyui`, `qwen3-tts`), so a node whose model lived on
 * another runtime silently skipped — including the built-in llama.cpp engine.
 */

/** An adapter paired with the model it will serve. */
export interface ResolvedModel<A> {
  adapter: A;
  model: Model;
}

type RegistryMatch = Awaited<ReturnType<AdapterRegistry['findModel']>>;

/** Strict check: model advertises `modality`, adapter claims to serve it. */
function isUsable(match: RegistryMatch, modality: Model['modality']): boolean {
  if (!match) return false;
  if (match.model.modality !== modality) return false;
  return match.adapter.getSupportedModalities().includes(modality);
}

/**
 * First model of `modality` in registry order, optionally narrowed to one runtime and
 * to a model `type` (`stt`/`tts` for audio).
 *
 * Registry order is the local-first policy: built-in engines (llama.cpp,
 * transformers.js) before external wrappers.
 */
async function firstCapable<A>(
  adapterRegistry: AdapterRegistry,
  modality: Model['modality'],
  runtime?: RuntimeType,
  type?: string,
): Promise<ResolvedModel<A> | undefined> {
  for (const adapter of adapterRegistry.getAll()) {
    if (runtime && adapter.type !== runtime) continue;
    if (!adapter.getSupportedModalities().includes(modality)) continue;
    const model = (await adapter.getModels()).find(
      (entry) => entry.modality === modality && (!type || entry.type === type),
    );
    if (model) return { adapter: adapter as unknown as A, model };
  }
  return undefined;
}

/**
 * Resolve a model of `modality`.
 *
 * With a `modelId` the registry is asked directly and the result is filtered by
 * capability; without one the first capable model is taken. `runtime` narrows both
 * paths, and `type` distinguishes audio `stt` from `tts`.
 */
export async function resolveModel<A>(
  adapterRegistry: AdapterRegistry,
  modality: Model['modality'],
  modelId?: string,
  runtime?: RuntimeType,
  type?: string,
): Promise<ResolvedModel<A> | undefined> {
  if (modelId) {
    const match = await adapterRegistry.findModel(modelId, runtime, modality);
    if (!isUsable(match, modality)) return undefined;
    if (type && match?.model.type !== type) return undefined;
    return { adapter: match?.adapter as unknown as A, model: match?.model as Model };
  }

  return firstCapable<A>(adapterRegistry, modality, runtime, type);
}

/** Text model (chat/completion), resolved local-first. */
export function resolveTextModel(
  adapterRegistry: AdapterRegistry,
  modelId?: string,
  runtime?: RuntimeType,
): Promise<ResolvedModel<TextAdapter> | undefined> {
  return resolveModel<TextAdapter>(adapterRegistry, 'text', modelId, runtime);
}

/** Image model (text-to-image / image-to-image), resolved local-first. */
export function resolveImageModel(
  adapterRegistry: AdapterRegistry,
  modelId?: string,
  runtime?: RuntimeType,
): Promise<ResolvedModel<ImageAdapter> | undefined> {
  return resolveModel<ImageAdapter>(adapterRegistry, 'image', modelId, runtime);
}

/** Video model, resolved local-first. */
export function resolveVideoModel(
  adapterRegistry: AdapterRegistry,
  modelId?: string,
  runtime?: RuntimeType,
): Promise<ResolvedModel<VideoAdapter> | undefined> {
  return resolveModel<VideoAdapter>(adapterRegistry, 'video', modelId, runtime);
}

/** Speech-to-text model. */
export function resolveSttModel(
  adapterRegistry: AdapterRegistry,
  modelId?: string,
  runtime?: RuntimeType,
): Promise<ResolvedModel<SttAdapter> | undefined> {
  return resolveModel<SttAdapter>(adapterRegistry, 'audio', modelId, runtime, 'stt');
}

/** Text-to-speech model. */
export function resolveTtsModel(
  adapterRegistry: AdapterRegistry,
  modelId?: string,
  runtime?: RuntimeType,
): Promise<ResolvedModel<TtsAdapter> | undefined> {
  return resolveModel<TtsAdapter>(adapterRegistry, 'audio', modelId, runtime, 'tts');
}
