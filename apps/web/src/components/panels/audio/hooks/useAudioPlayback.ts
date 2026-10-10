import { useCallback } from 'react';
import { useAudioStore } from '@/stores/audioStore';

/**
 * Single shared <audio> element for the whole panel — playback is inherently
 * one-at-a-time (tracked by `currentlyPlaying` in the store), so a module-level
 * element avoids prop-drilling a ref through every card.
 */
let sharedAudioElement: HTMLAudioElement | null = null;

function getAudioElement(): HTMLAudioElement {
  if (!sharedAudioElement) sharedAudioElement = new Audio();
  return sharedAudioElement;
}

/** Triggers a browser download for an audio URL. */
export function downloadAudio(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
}

export function useAudioPlayback() {
  const currentlyPlaying = useAudioStore((s) => s.currentlyPlaying);
  const setCurrentlyPlaying = useAudioStore((s) => s.setCurrentlyPlaying);

  const togglePlayback = useCallback(
    (audioUrl: string, id: string) => {
      const audio = getAudioElement();
      if (currentlyPlaying === id) {
        audio.pause();
        setCurrentlyPlaying(null);
      } else {
        audio.src = audioUrl;
        void audio.play();
        setCurrentlyPlaying(id);
      }
    },
    [currentlyPlaying, setCurrentlyPlaying],
  );

  return { currentlyPlaying, togglePlayback };
}
