import { describe, it, expect, beforeEach } from 'vitest';
import { useImageStore } from './imageStore';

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

  describe('addExternalImage (Storage panel handoff)', () => {
    it('registers the file as a history entry and selects it', () => {
      const store = useImageStore;
      store.getState().addExternalImage('http://localhost:3001/api/files/lofiaistudio/images/a/img.png', 'img.png');

      const [entry] = store.getState().images;
      expect(entry.url).toContain('img.png');
      expect(entry.prompt).toBe('img.png');
      expect(entry.modelId).toBe('storage');
      expect(store.getState().selectedImage?.id).toBe(entry.id);
      expect(store.getState().selectedHistoryImage?.id).toBe(entry.id);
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
});
