import { useCallback, useEffect, useState } from 'react';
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

/**
 * Playback position (0–1) for one result, so its waveform can show how far it
 * has been played.
 *
 * A separate hook from `useAudioPlayback` because it listens to `timeupdate`:
 * folding that into the play/pause hook would re-render every result card in the
 * list several times a second while one clip plays. Here the listener is only
 * attached while this id is the one playing, so exactly one card re-renders.
 */
export function useAudioPlaybackProgress(id: string): number {
  const currentlyPlaying = useAudioStore((s) => s.currentlyPlaying);
  const [progress, setProgress] = useState(0);
  const active = currentlyPlaying === id;

  useEffect(() => {
    if (!active) {
      setProgress(0);
      return;
    }
    const audio = getAudioElement();
    const update = () => {
      const { duration, currentTime } = audio;
      setProgress(Number.isFinite(duration) && duration > 0 ? Math.min(1, currentTime / duration) : 0);
    };
    update();
    audio.addEventListener('timeupdate', update);
    audio.addEventListener('ended', update);
    return () => {
      audio.removeEventListener('timeupdate', update);
      audio.removeEventListener('ended', update);
    };
  }, [active]);

  return active ? progress : 0;
}
