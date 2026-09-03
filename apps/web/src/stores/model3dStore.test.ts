import { describe, it, expect, beforeEach } from 'vitest';
import { useModel3DStore } from './model3dStore';

function makeModel(id: string) {
  return {
    id,
    url: `https://cdn.example/model-${id}.glb`,
    prompt: 'a stylized lantern',
    params: { format: 'glb' as const },
    modelId: 'trellis',
    timestamp: new Date(),
    seed: 42,
  };
}

describe('useModel3DStore', () => {
  beforeEach(() => {
    useModel3DStore.setState({
      models: [],
      selectedModel: null,
      prompt: '',
      negativePrompt: '',
      referenceImage: null,
      referenceImageFile: null,
      isGenerating: false,
      viewMode: 'grid',
      density: 'comfortable',
    });
  });

  it('addModels prepends generated models', () => {
    const store = useModel3DStore;
    store.getState().addModels([makeModel('first')]);
    store.getState().addModels([makeModel('second')]);
    expect(store.getState().models.map((m) => m.id)).toEqual(['second', 'first']);
  });

  it('removeModel drops the entry and clears the selection when it was selected', () => {
    const store = useModel3DStore;
    store.getState().addModels([makeModel('a')]);
    store.getState().setSelectedModel(store.getState().models[0]);
    store.getState().removeModel('a');
    expect(store.getState().models).toHaveLength(0);
    expect(store.getState().selectedModel).toBeNull();
  });

  it('removeModel keeps unrelated selections intact', () => {
    const store = useModel3DStore;
    store.getState().addModels([makeModel('a'), makeModel('b')]);
    store.getState().setSelectedModel(store.getState().models[1]);
    store.getState().removeModel('a');
    expect(store.getState().models.map((m) => m.id)).toEqual(['b']);
    expect(store.getState().selectedModel?.id).toBe('b');
  });

  it('clearModels empties models and selection', () => {
    const store = useModel3DStore;
    store.getState().addModels([makeModel('a')]);
    store.getState().setSelectedModel(store.getState().models[0]);
    store.getState().clearModels();
    expect(store.getState().models).toHaveLength(0);
    expect(store.getState().selectedModel).toBeNull();
  });

  it('saveConfig and loadConfigIntoGenerator round-trip prompt and params', () => {
    const store = useModel3DStore;
    store.getState().saveConfig('Config A', 'a spaceship', 'ugly', 'text-to-3d', { steps: 40, cfgScale: 8 });
    expect(store.getState().savedConfigs).toHaveLength(1);

    store.getState().loadConfigIntoGenerator(store.getState().savedConfigs[0]);
    const state = store.getState();
    expect(state.prompt).toBe('a spaceship');
    expect(state.negativePrompt).toBe('ugly');
    expect(state.mode).toBe('text-to-3d');
    expect(state.params.steps).toBe(40);
    expect(state.params.cfgScale).toBe(8);
  });

  it('toggleStar adds/removes star status', () => {
    const store = useModel3DStore;
    expect(store.getState().isStarred('x')).toBe(false);
    store.getState().toggleStar('x');
    expect(store.getState().isStarred('x')).toBe(true);
    store.getState().toggleStar('x');
    expect(store.getState().isStarred('x')).toBe(false);
  });
});