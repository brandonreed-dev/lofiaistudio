import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Model } from '@lofiaistudio/shared';
import type { SavedVideoConfig } from '@/stores/videoStore';
import { applyVideoTemplate } from './applyVideoTemplate';
import { useVideoStore } from '@/stores/videoStore';
import { useModelStore } from '@/stores';
import { modelKeys } from '@/lib/queries/models';
import { queryClient } from '@/lib/queryClient';

/**
 * Applying a saved video template.
 *
 * Two things can silently disagree here, and both did before this helper existed: the params/prompt
 * restored by the store and the model the generator would run. The template carries a `modelId`, so
 * the provider is resolved from that model's runtime — a template saved on ComfyUI must not be run
 * on whatever provider happened to be selected.
 */
function config(overrides: Partial<SavedVideoConfig> = {}): SavedVideoConfig {
  return {
    id: 't1',
    name: 'Slow pan',
    prompt: 'A slow pan over a city at night',
    negativePrompt: 'blurry',
    params: { width: 832, height: 480, frames: 81 },
    modelId: 'm-wan',
    createdAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  } as SavedVideoConfig;
}

function model(overrides: Partial<Model> = {}): Model {
  return { id: 'm-wan', name: 'Wan 2.2', runtime: 'comfyui', modality: 'video', ...overrides } as Model;
}

beforeEach(() => {
  queryClient.clear();
  useVideoStore.setState({ prompt: '', negativePrompt: '', params: {} });
  useModelStore.setState({ selectModelForProvider: vi.fn() });
});

describe('applyVideoTemplate', () => {
  it('restores the prompt, the negative prompt and the params', () => {
    applyVideoTemplate(config());

    const state = useVideoStore.getState();
    expect(state.prompt).toBe('A slow pan over a city at night');
    expect(state.negativePrompt).toBe('blurry');
    expect(state.params).toEqual({ width: 832, height: 480, frames: 81 });
  });

  it('resolves the provider from the saved model, so the two cannot disagree', () => {
    queryClient.setQueryData(modelKeys.forModality('video'), [model()]);
    const selectModelForProvider = vi.fn();
    useModelStore.setState({ selectModelForProvider });

    applyVideoTemplate(config());

    expect(selectModelForProvider).toHaveBeenCalledWith('video', 'comfyui', 'm-wan');
  });

  it('passes a null provider when the saved model is no longer installed', () => {
    queryClient.setQueryData(modelKeys.forModality('video'), [model({ id: 'other' })]);
    const selectModelForProvider = vi.fn();
    useModelStore.setState({ selectModelForProvider });

    applyVideoTemplate(config());

    // The model id is kept so a reinstall picks it up again; the provider cannot be claimed.
    expect(selectModelForProvider).toHaveBeenCalledWith('video', null, 'm-wan');
  });

  it('touches the model selection not at all when the template names no model', () => {
    const selectModelForProvider = vi.fn();
    useModelStore.setState({ selectModelForProvider });

    applyVideoTemplate(config({ modelId: '' }));

    expect(selectModelForProvider).not.toHaveBeenCalled();
    expect(useVideoStore.getState().prompt).toBe('A slow pan over a city at night');
  });
});
