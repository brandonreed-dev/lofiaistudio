import { useImageStore, type GeneratedImage } from '@/stores/imageStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { variationSeed } from '../imageParamsHelpers';
import { imageFilename } from '../imagePromptHelpers';
import { downloadImage } from './useImageDownloads';
import { useImageGeneration } from './useImageGeneration';
import { useImageSaveToStorage } from './useImageSaveToStorage';

/**
 * Everything the panel does *to* an image, in one place.
 *
 * The generator's tiles, the history grid and the lightbox all offer the same
 * actions, so they share one hook rather than three near-copies. It is called
 * once at the panel root and handed down as a single typed object, which keeps
 * the prop surface small and means the storage lookup and the generate callback
 * exist once rather than per tile.
 */
export interface ImageActions {
  /** "Reuse settings" — load the image's prompt/params back into the generator. */
  reuseSettings: (image: GeneratedImage) => void;
  /** "Use as reference" — turns the next run into image-to-image. */
  useAsReference: (image: GeneratedImage) => void;
  /** "Make variation" — same prompt, the next seed along. */
  makeVariation: (image: GeneratedImage) => void;
  download: (image: GeneratedImage) => void;
  /** "Save to Storage" — copies the render into a Storage source. */
  saveToStorage: (image: GeneratedImage) => void;
  /** Drops the image from the session's history. */
  remove: (image: GeneratedImage) => void;
  savingToStorage: boolean;
  canSaveToStorage: boolean;
}

export interface ImageActionsOptions {
  /** The root shows the generator again after a config has been loaded. */
  onReuseSettings: (image: GeneratedImage) => void;
}

export function useImageActions({ onReuseSettings }: ImageActionsOptions): ImageActions {
  const { generate } = useImageGeneration();
  const setPrompt = useImageStore((s) => s.setPrompt);
  const setParams = useImageStore((s) => s.setParams);
  const setReferenceImage = useImageStore((s) => s.setReferenceImage);
  const setReferenceImageFile = useImageStore((s) => s.setReferenceImageFile);
  const removeImage = useImageStore((s) => s.removeImage);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const storage = useImageSaveToStorage();

  return {
    reuseSettings: onReuseSettings,

    useAsReference: (image) => {
      setReferenceImage(image.url);
      // A URL reference has no File behind it, so the tile must not claim a name.
      setReferenceImageFile(null);
      pushToast('Reference set — adjust the denoise strength before generating.');
    },

    makeVariation: (image) => {
      const seed = variationSeed(image.seed);
      // The store is updated *and* the values are passed through, because this
      // callback would otherwise still see the pre-change prompt and seed.
      setPrompt(image.prompt);
      setParams({ seed });
      pushToast(`Variation requested — rendering seed ${seed}.`);
      void generate({ prompt: image.prompt, seed });
    },

    download: (image) => void downloadImage(image.url, imageFilename(image)),

    saveToStorage: (image) => void storage.save(image),

    remove: (image) => {
      removeImage(image.id);
      pushToast('Removed from history');
    },

    savingToStorage: storage.saving,
    canSaveToStorage: storage.canSave,
  };
}
