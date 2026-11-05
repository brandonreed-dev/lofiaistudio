import { describe, it, expect, beforeEach } from 'vitest';
import { model3dModeFor, useModel3DStore } from './model3dStore';
import { installMemoryStorage } from './shared/testStorage';
import { useProjectScopeStore } from './projectScopeStore';

installMemoryStorage();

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
      thumbnails: {},
      prompt: '',
      negativePrompt: '',
      referenceImage: null,
      referenceImageFile: null,
      isGenerating: false,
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
    expect(state.params.steps).toBe(40);
    expect(state.params.cfgScale).toBe(8);
  });

  it('saveConfig keeps the model and description that the Templates tab restores', () => {
    const store = useModel3DStore;
    store
      .getState()
      .saveConfig('Vase', 'a vase', '', 'text-to-3d', { steps: 25 }, 'hunyuan_3d_v2.1.safetensors', 'Blue glaze');

    expect(store.getState().savedConfigs[0]).toMatchObject({
      name: 'Vase',
      modelId: 'hunyuan_3d_v2.1.safetensors',
      description: 'Blue glaze',
    });
  });

  it('derives the flow from the reference image instead of storing a mode', () => {
    expect(model3dModeFor(null)).toBe('text-to-3d');
    expect(model3dModeFor('data:image/png;base64,AAA')).toBe('image-to-3d');
  });

  it('keeps snapshot thumbnails with their model and drops them on delete', () => {
    const store = useModel3DStore;
    store.getState().addModels([makeModel('a')]);
    store.getState().setThumbnail('a', 'data:image/png;base64,THUMB');
    expect(store.getState().thumbnails.a).toBe('data:image/png;base64,THUMB');

    store.getState().removeModel('a');
    expect(store.getState().thumbnails).toEqual({});
  });

  it('clearModels empties the snapshot cache too', () => {
    const store = useModel3DStore;
    store.getState().addModels([makeModel('a')]);
    store.getState().setThumbnail('a', 'data:image/png;base64,THUMB');
    store.getState().clearModels();
    expect(store.getState().thumbnails).toEqual({});
  });

  it('toggleStar adds/removes star status', () => {
    const store = useModel3DStore;
    expect(store.getState().isStarred('x')).toBe(false);
    store.getState().toggleStar('x');
    expect(store.getState().isStarred('x')).toBe(true);
    store.getState().toggleStar('x');
    expect(store.getState().isStarred('x')).toBe(false);
  });

  describe('addExternalModel (Storage panel handoff)', () => {
    it('registers the file as a history entry and selects it', () => {
      const store = useModel3DStore;
      store.getState().addExternalModel('http://localhost:3001/api/files/lofiaistudio/3d/a/mesh.glb', 'mesh.glb');

      const [entry] = store.getState().models;
      expect(entry.url).toContain('mesh.glb');
      expect(entry.prompt).toBe('mesh.glb');
      expect(entry.modelId).toBe('storage');
      expect(store.getState().selectedModel?.id).toBe(entry.id);
    });

    it('derives the viewer format from the filename', () => {
      const store = useModel3DStore;
      store.getState().addExternalModel('/api/files/x/rig.ply', 'rig.ply');
      expect(store.getState().models[0].params.format).toBe('ply');

      // gltf is served by model-viewer through the same glb code path.
      store.getState().addExternalModel('/api/files/x/scene.gltf', 'scene.gltf');
      expect(store.getState().models[0].params.format).toBe('glb');

      // Unknown/absent extensions keep the glb default rather than guessing.
      store.getState().addExternalModel('/api/files/x/mystery', 'mystery');
      expect(store.getState().models[0].params.format).toBe('glb');
    });

    it('focuses the existing entry instead of duplicating on re-open', () => {
      const store = useModel3DStore;
      const url = '/api/files/lofiaistudio/3d/b/mesh.glb';
      store.getState().addExternalModel(url, 'mesh.glb');
      const firstId = store.getState().models[0].id;

      store.getState().addExternalModel(url, 'mesh.glb');

      expect(store.getState().models).toHaveLength(1);
      expect(store.getState().models[0].id).toBe(firstId);
      expect(store.getState().selectedModel?.id).toBe(firstId);
    });

    it('keeps generated models alongside externally opened files', () => {
      const store = useModel3DStore;
      store.getState().addModels([makeModel('gen')]);
      store.getState().addExternalModel('/api/files/x/extra.glb', 'extra.glb');

      expect(store.getState().models.map((m) => m.modelId)).toEqual(['storage', 'trellis']);
    });
  });

  describe('workflow selection', () => {
    it('persists the selected workflow id so it survives a panel remount', () => {
      const store = useModel3DStore;
      store.getState().setSelectedWorkflowId('studio:3d_hunyuans3d');

      expect(store.getState().selectedWorkflowId).toBe('studio:3d_hunyuans3d');
      expect(localStorage.getItem('lofiaistudio.model3d.workflowId')).toBe('studio:3d_hunyuans3d');

      // Clearing falls back to the runtime's built-in template.
      store.getState().setSelectedWorkflowId('');
      expect(localStorage.getItem('lofiaistudio.model3d.workflowId')).toBe('');
    });
  });
});

describe('project attribution', () => {
  it('stamps a generated model with the project in scope, keeping an existing stamp', () => {
    useProjectScopeStore.setState({ scopeId: 'project-aiclip' });
    useModel3DStore.getState().addModels([makeModel('a')]);
    expect(useModel3DStore.getState().models[0]!.projectId).toBe('project-aiclip');

    useModel3DStore.getState().addModels([{ ...makeModel('b'), projectId: 'project-internal' }]);
    expect(useModel3DStore.getState().models[0]!.projectId).toBe('project-internal');
    useProjectScopeStore.setState({ scopeId: '' });
  });
});
