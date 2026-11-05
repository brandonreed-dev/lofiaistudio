import { describe, it, expect, beforeEach } from 'vitest';
import { useImageStore } from './imageStore';
import { installMemoryStorage } from './shared/testStorage';
import { useProjectScopeStore } from './projectScopeStore';

installMemoryStorage();

function makeImage(id: string) {
  return {
    id,
    url: `https://cdn.example/image-${id}.png`,
    prompt: 'a scenic landscape',
    params: { steps: 20, cfgScale: 7.5 },
    modelId: 'sd_xl_base',
    timestamp: new Date(),
    seed: 42,
  };
}

describe('useImageStore (ComfyUI parity)', () => {
  beforeEach(() => {
    useImageStore.setState({
      images: [],
      selectedImage: null,
      selectedHistoryImage: null,
      prompt: '',
      negativePrompt: '',
      referenceImage: null,
      referenceImageFile: null,
      isGenerating: false,
      viewMode: 'grid',
      workflows: [],
      workflowsError: null,
      workflowsLoading: false,
    });
  });

  it('addImages prepends generated images', () => {
    const store = useImageStore;
    store.getState().addImages([makeImage('first')]);
    store.getState().addImages([makeImage('second')]);
    expect(store.getState().images.map((m) => m.id)).toEqual(['second', 'first']);
  });

  describe('removeImage (the lightbox Delete)', () => {
    it('drops just that image', () => {
      const store = useImageStore;
      store.getState().addImages([makeImage('keep'), makeImage('drop')]);

      store.getState().removeImage('drop');

      expect(store.getState().images.map((m) => m.id)).toEqual(['keep']);
    });

    it('closes the lightbox when the open image is deleted', () => {
      const store = useImageStore;
      store.getState().addImages([makeImage('open')]);
      store.getState().setSelectedImage(store.getState().images[0]);

      store.getState().removeImage('open');

      expect(store.getState().selectedImage).toBeNull();
    });

    it('leaves an unrelated lightbox target alone', () => {
      const store = useImageStore;
      store.getState().addImages([makeImage('other'), makeImage('drop')]);
      const other = store.getState().images.find((m) => m.id === 'other')!;
      store.getState().setSelectedImage(other);

      store.getState().removeImage('drop');

      expect(store.getState().selectedImage?.id).toBe('other');
    });
  });

  describe('addExternalImage (Storage panel handoff)', () => {
    it('registers the file as a history entry and opens it', () => {
      const store = useImageStore;
      store.getState().addExternalImage('http://localhost:3001/api/files/lofiaistudio/images/a/img.png', 'img.png');

      const [entry] = store.getState().images;
      expect(entry.url).toContain('img.png');
      expect(entry.prompt).toBe('img.png');
      expect(entry.modelId).toBe('storage');
      expect(store.getState().selectedImage?.id).toBe(entry.id);
    });

    it('focuses the existing entry instead of duplicating on re-open', () => {
      const store = useImageStore;
      const url = '/api/files/lofiaistudio/images/b/img.png';
      store.getState().addExternalImage(url, 'img.png');
      const firstId = store.getState().images[0].id;

      store.getState().addExternalImage(url, 'img.png');

      expect(store.getState().images).toHaveLength(1);
      expect(store.getState().images[0].id).toBe(firstId);
      expect(store.getState().selectedImage?.id).toBe(firstId);
    });

    it('keeps generated images alongside externally opened files', () => {
      const store = useImageStore;
      store.getState().addImages([makeImage('gen')]);
      store.getState().addExternalImage('/api/files/x/extra.png', 'extra.png');

      expect(store.getState().images.map((m) => m.modelId)).toEqual(['storage', 'sd_xl_base']);
    });
  });

  describe('workflow selection', () => {
    it('persists the selected workflow id so it survives a panel remount', () => {
      const store = useImageStore;
      store.getState().setSelectedWorkflowId('studio:image_sdxl_base');

      expect(store.getState().selectedWorkflowId).toBe('studio:image_sdxl_base');
      expect(localStorage.getItem('lofiaistudio.image.workflowId')).toBe('studio:image_sdxl_base');

      // Clearing falls back to the runtime's built-in template.
      store.getState().setSelectedWorkflowId('');
      expect(localStorage.getItem('lofiaistudio.image.workflowId')).toBe('');
    });
  });

  describe('config templates', () => {
    beforeEach(() => {
      useImageStore.setState({ savedConfigs: [], selectedWorkflowId: '' });
    });

    it('saveConfig captures prompt, negativePrompt and params without a mode field', () => {
      useImageStore.getState().saveConfig('My Template', 'a red fox', 'blurry', { steps: 30, cfgScale: 8 });

      const [config] = useImageStore.getState().savedConfigs;
      expect(config).toMatchObject({
        name: 'My Template',
        prompt: 'a red fox',
        negativePrompt: 'blurry',
        params: { steps: 30, cfgScale: 8 },
      });
      expect(config).not.toHaveProperty('mode');
      expect(config.description).toBeUndefined();
    });

    it('saveConfig stores an optional description', () => {
      useImageStore.getState().saveConfig('T', 'p', '', {}, 'my setup');
      expect(useImageStore.getState().savedConfigs[0].description).toBe('my setup');
    });

    it('loadConfigIntoGenerator restores prompt, negativePrompt, params and workflow', () => {
      useImageStore.getState().loadConfigIntoGenerator({
        id: 'cfg-1',
        name: 'T',
        prompt: 'a castle',
        negativePrompt: 'watermark',
        params: { steps: 40, workflowId: 'studio:x' },
        createdAt: new Date().toISOString(),
      });

      const s = useImageStore.getState();
      expect(s.prompt).toBe('a castle');
      expect(s.negativePrompt).toBe('watermark');
      expect(s.params.steps).toBe(40);
      expect(s.selectedWorkflowId).toBe('studio:x');
    });

    it('loadConfigIntoGenerator keeps the current workflow when the config has none', () => {
      useImageStore.getState().setSelectedWorkflowId('studio:keep');
      useImageStore.getState().loadConfigIntoGenerator({
        id: 'cfg-2',
        name: 'T',
        prompt: 'x',
        negativePrompt: '',
        params: {},
        createdAt: '',
      });
      expect(useImageStore.getState().selectedWorkflowId).toBe('studio:keep');
    });
  });
});

describe('project attribution', () => {
  beforeEach(() => {
    useImageStore.setState({ images: [] });
    useProjectScopeStore.setState({ scopeId: '' });
  });

  it('stamps a generated image with the project in scope, and leaves an existing stamp alone', () => {
    useProjectScopeStore.setState({ scopeId: 'project-aiclip' });

    useImageStore.getState().addImages([makeImage('a')]);
    expect(useImageStore.getState().images[0]!.projectId).toBe('project-aiclip');

    // Re-imported history keeps the project it was generated in rather than being re-attributed.
    useImageStore.getState().addImages([{ ...makeImage('b'), projectId: 'project-internal' }]);
    expect(useImageStore.getState().images[0]!.projectId).toBe('project-internal');
  });

  it('falls back to Internal when nothing is scoped', () => {
    useImageStore.getState().addImages([makeImage('c')]);

    // There is no "no project" state: a studio-wide generation belongs to Internal.
    expect(useImageStore.getState().images[0]!.projectId).toBe('project-internal');
  });
});
