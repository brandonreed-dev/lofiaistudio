import { useCallback } from 'react';
import { useVideoStore } from '@/stores/videoStore';

/**
 * Single shared <video> element for panel-wide playback — playback is
 * one-at-a-time, tracked by `currentlyPlaying` in the store, so a
 * module-level element avoids prop-drilling a ref. The hidden <video> the
 * panel root used to render is no longer needed.
 */
let sharedVideoElement: HTMLVideoElement | null = null;

function getVideoElement(): HTMLVideoElement {
  if (!sharedVideoElement) sharedVideoElement = document.createElement('video');
  return sharedVideoElement;
}

export function useVideoPlayback() {
  const currentlyPlaying = useVideoStore((s) => s.currentlyPlaying);
  const setCurrentlyPlaying = useVideoStore((s) => s.setCurrentlyPlaying);

  const togglePlayback = useCallback(
    (url: string, id: string) => {
      const video = getVideoElement();
      if (currentlyPlaying === id) {
        video.pause();
        setCurrentlyPlaying(null);
      } else {
        video.src = url;
        void video.play();
        setCurrentlyPlaying(id);
      }
    },
    [currentlyPlaying, setCurrentlyPlaying],
  );

  return { currentlyPlaying, togglePlayback };
}
