import type { Model, RuntimeType } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import type { AudioAdapter, VideoAdapter } from '../../adapters/base.js';

/**
 * Resolve a video-capable model by id, optionally scoped to a runtime.
 *
 * Performs the *strict* modality/adapter-capability filtering that the
 * generation routes require (the registry's `findModel` only matches by id,
 * so we additionally verify the model advertises `video` and that the adapter
 * claims to support it). Returns `undefined` when no usable match exists.
 */
export async function resolveVideoModel(
  adapterRegistry: AdapterRegistry,
  modelId: string,
  runtime?: RuntimeType,
): Promise<{ adapter: VideoAdapter; model: Model } | undefined> {
  const match = await adapterRegistry.findModel(modelId, runtime);
  if (!match) return undefined;
  if (match.model.modality !== 'video') return undefined;
  if (!match.adapter.getSupportedModalities().includes('video')) return undefined;
  return { adapter: match.adapter as VideoAdapter, model: match.model };
}

/**
 * Resolve an audio-capable model by id, optionally scoped to a runtime.
 *
 * Same strict filtering as `resolveVideoModel` but for the `audio` modality.
 */
export async function resolveAudioModel(
  adapterRegistry: AdapterRegistry,
  modelId: string,
  runtime?: RuntimeType,
): Promise<{ adapter: AudioAdapter; model: Model } | undefined> {
  const match = await adapterRegistry.findModel(modelId, runtime);
  if (!match) return undefined;
  if (match.model.modality !== 'audio') return undefined;
  if (!match.adapter.getSupportedModalities().includes('audio')) return undefined;
  return { adapter: match.adapter as AudioAdapter, model: match.model };
}
