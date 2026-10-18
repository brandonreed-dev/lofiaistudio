import { useModel3DStore, type GeneratedModel3D } from '@/stores/model3dStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { variationSeed } from '../model3dParamsHelpers';
import { model3dFilename } from '../model3dPromptHelpers';
import { downloadModel3D } from './useModel3DDownloads';
import { useModel3DGeneration } from './useModel3DGeneration';
import { useModel3DSaveToStorage } from './useModel3DSaveToStorage';

/**
 * Everything the panel does *to* a model, in one place.
 *
 * The viewport, the thumbnail strip, the history grid and the details panel all
 * offer the same actions, so they share one hook rather than four near-copies. It
 * is called once at the panel root and handed down as a single typed object, which
 * keeps the prop surface small and means the storage lookup and the generate
 * callback exist once rather than per tile.
 */
export interface Model3DActions {
  /** "Open" — show the model in the generator's viewport. */
  openInViewport: (model: GeneratedModel3D) => void;
  /** "Reuse settings" — load the model's prompt/params back into the generator. */
  reuseSettings: (model: GeneratedModel3D) => void;
  /** "Make variation" — same prompt, the next seed along. */
  makeVariation: (model: GeneratedModel3D) => void;
  download: (model: GeneratedModel3D) => void;
  /** "Save to Storage" — copies the mesh into a Storage source. */
  saveToStorage: (model: GeneratedModel3D) => void;
  /** Drops the model from the session's results. */
  remove: (model: GeneratedModel3D) => void;
  savingToStorage: boolean;
  canSaveToStorage: boolean;
}

export interface Model3DActionsOptions {
  /** The root shows the generator again after a config has been loaded. */
  onReuseSettings: (model: GeneratedModel3D) => void;
  /** The root selects the model and switches to the generator tab. */
  onOpenInViewport: (model: GeneratedModel3D) => void;
}

export function useModel3DActions({ onReuseSettings, onOpenInViewport }: Model3DActionsOptions): Model3DActions {
  const { generate } = useModel3DGeneration();
  const setPrompt = useModel3DStore((s) => s.setPrompt);
  const setParams = useModel3DStore((s) => s.setParams);
  const removeModel = useModel3DStore((s) => s.removeModel);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const storage = useModel3DSaveToStorage();

  return {
    openInViewport: onOpenInViewport,
    reuseSettings: onReuseSettings,

    makeVariation: (model) => {
      const seed = variationSeed(model.seed);
      // The store is updated *and* the values are passed through, because this
      // callback would otherwise still see the pre-change prompt and seed.
      setPrompt(model.prompt);
      setParams({ seed });
      pushToast(`Variation requested — building seed ${seed}.`);
      void generate({ prompt: model.prompt, seed });
    },

    download: (model) => downloadModel3D(model.url, model3dFilename(model)),

    saveToStorage: (model) => void storage.save(model),

    remove: (model) => {
      removeModel(model.id);
      pushToast('Removed from history');
    },

    savingToStorage: storage.saving,
    canSaveToStorage: storage.canSave,
  };
}
