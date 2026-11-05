import { describe, it, expect, beforeEach } from 'vitest';
import { useVideoStore, videoModeFor } from './videoStore';
import { installMemoryStorage } from './shared/testStorage';
import { useProjectScopeStore } from './projectScopeStore';

installMemoryStorage();

describe('videoModeFor', () => {
  it('derives image-to-video from a reference image, text-to-video otherwise', () => {
    expect(videoModeFor(null)).toBe('text-to-video');
    expect(videoModeFor('data:image/png;base64,abc')).toBe('image-to-video');
  });
});

describe('useVideoStore (video parity)', () => {
  beforeEach(() => {
    useVideoStore.setState({
      videos: [],
      prompt: '',
      negativePrompt: '',
      referenceImage: null,
      referenceImageFile: null,
      isGenerating: false,
      savedConfigs: [],
      selectedWorkflowId: '',
    });
  });

  it('has no independent mode state — the flow is derived from the reference image', () => {
    expect(useVideoStore.getState()).not.toHaveProperty('mode');
    expect(useVideoStore.getState()).not.toHaveProperty('setMode');
  });

  describe('config templates', () => {
    it('saveConfig captures prompt, negativePrompt, params, model, mode and description', () => {
      useVideoStore
        .getState()
        .saveConfig('My Template', 'a red fox', 'blurry', { steps: 20 }, 'wan', 'image-to-video', 'my setup');

      const [config] = useVideoStore.getState().savedConfigs;
      expect(config).toMatchObject({
        name: 'My Template',
        prompt: 'a red fox',
        negativePrompt: 'blurry',
        params: { steps: 20 },
        modelId: 'wan',
        mode: 'image-to-video',
        description: 'my setup',
      });
    });

    it('deleteConfig removes a saved template', () => {
      useVideoStore.getState().saveConfig('T', 'p', undefined, {}, 'wan', 'text-to-video');
      const id = useVideoStore.getState().savedConfigs[0].id;

      useVideoStore.getState().deleteConfig(id);

      expect(useVideoStore.getState().savedConfigs).toHaveLength(0);
    });

    it('loadConfigIntoGenerator restores prompt, negativePrompt, params and workflow', () => {
      useVideoStore.getState().loadConfigIntoGenerator({
        id: 'cfg-1',
        name: 'T',
        prompt: 'a red fox',
        negativePrompt: 'blurry',
        params: { steps: 30, workflowId: 'studio:video_wan' },
        modelId: 'wan',
        createdAt: new Date().toISOString(),
        mode: 'image-to-video',
      });

      const state = useVideoStore.getState();
      expect(state.prompt).toBe('a red fox');
      expect(state.negativePrompt).toBe('blurry');
      expect(state.params).toMatchObject({ steps: 30, workflowId: 'studio:video_wan' });
      expect(state.selectedWorkflowId).toBe('studio:video_wan');
    });
  });
});

describe('project attribution', () => {
  it('stamps a generated clip with the project in scope', () => {
    useProjectScopeStore.setState({ scopeId: 'project-aiclip' });

    useVideoStore.getState().addVideo({
      id: 'v1',
      url: 'blob:v1',
      prompt: 'a slow pan',
      params: {},
      modelId: 'wan',
      timestamp: new Date(),
      duration: 4,
      frames: 96,
    });

    // The gallery filters by this, so it has to be on the stored row (and in the persisted history).
    expect(useVideoStore.getState().videos[0]!.projectId).toBe('project-aiclip');
    expect(useVideoStore.getState().history[0]!.projectId).toBe('project-aiclip');
    useProjectScopeStore.setState({ scopeId: '' });
  });
});
