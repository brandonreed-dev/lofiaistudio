import { useVideoStore, type GeneratedVideo } from '@/stores/videoStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { variationSeed } from '../videoParamsHelpers';
import { videoFilename } from '../videoPromptHelpers';
import { downloadVideo } from './useVideoDownloads';
import { useLastFrame } from './useLastFrame';
import { useVideoGeneration } from './useVideoGeneration';
import { useVideoSaveToStorage } from './useVideoSaveToStorage';

/**
 * Everything the panel does *to* a clip, in one place.
 *
 * The generator's grid, the history grid and the lightbox all offer the same
 * actions, so they share one hook rather than three near-copies. It is called
 * once at the panel root and handed down as a single typed object, which keeps
 * the prop surface small and means the storage lookup, the last-frame extractor
 * and the generate callback exist once rather than per tile.
 */
export interface VideoActions {
  /** "Reuse settings" — load the clip's prompt/params back into the generator. */
  reuseSettings: (video: GeneratedVideo) => void;
  /** "Make variation" — same prompt, the next seed along. */
  makeVariation: (video: GeneratedVideo) => void;
  download: (video: GeneratedVideo) => void;
  /** "Save to Storage" — copies the clip into a Storage source. */
  saveToStorage: (video: GeneratedVideo) => void;
  /** "Continue from last frame" — that frame becomes the next run's start frame. */
  continueFromLastFrame: (video: GeneratedVideo) => void;
  /** Drops the clip from the session's history. */
  remove: (video: GeneratedVideo) => void;
  savingToStorage: boolean;
  canSaveToStorage: boolean;
  extractingFrame: boolean;
}

export interface VideoActionsOptions {
  /** The root shows the generator again after a config has been loaded. */
  onReuseSettings: (video: GeneratedVideo) => void;
}

export function useVideoActions({ onReuseSettings }: VideoActionsOptions): VideoActions {
  const { generate } = useVideoGeneration();
  const setPrompt = useVideoStore((s) => s.setPrompt);
  const setParams = useVideoStore((s) => s.setParams);
  const removeVideo = useVideoStore((s) => s.removeVideo);
  const setSelectedVideo = useVideoStore((s) => s.setSelectedVideo);
  const setReferenceImage = useVideoStore((s) => s.setReferenceImage);
  const setReferenceImageFile = useVideoStore((s) => s.setReferenceImageFile);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const storage = useVideoSaveToStorage();
  const lastFrame = useLastFrame();

  return {
    reuseSettings: onReuseSettings,

    makeVariation: (video) => {
      const seed = variationSeed(video.params.seed);
      // The store is updated *and* the values are passed through, because this
      // callback would otherwise still see the pre-change prompt and seed.
      setPrompt(video.prompt);
      setParams({ seed });
      pushToast(`Variation requested — rendering seed ${seed}.`);
      void generate({ prompt: video.prompt, seed });
    },

    download: (video) => downloadVideo(video.url, videoFilename(video)),

    saveToStorage: (video) => void storage.save(video),

    continueFromLastFrame: (video) => {
      void (async () => {
        const frame = await lastFrame.extract(video.url);
        if (!frame) {
          pushToast('Could not read the last frame of this clip — set a start frame manually instead.');
          return;
        }
        setReferenceImage(frame);
        // The frame is a data URL with no File behind it, so the composer must
        // not claim a filename.
        setReferenceImageFile(null);
        setSelectedVideo(null);
        pushToast('Last frame set as the start frame — edit the prompt and Generate.');
      })();
    },

    remove: (video) => {
      removeVideo(video.id);
      pushToast('Removed from history');
    },

    savingToStorage: storage.saving,
    canSaveToStorage: storage.canSave,
    extractingFrame: lastFrame.extracting,
  };
}
