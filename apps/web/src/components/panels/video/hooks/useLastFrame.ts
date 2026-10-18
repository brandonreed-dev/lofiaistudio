import { useCallback, useState } from 'react';

/** How long to wait for the browser to decode and seek before giving up. */
const EXTRACT_TIMEOUT_MS = 10_000;

export interface LastFrameState {
  extracting: boolean;
  /**
   * The clip's final frame as a JPEG data URL, or `null` when it could not be
   * read (unsupported codec, tainted canvas, a stalled decode).
   */
  extract: (url: string) => Promise<string | null>;
}

/**
 * "Continue from last frame" — reads the *actual* last frame out of a rendered
 * clip so it can become the next run's start frame.
 *
 * An off-DOM `<video>` is seeked to the end and drawn to a canvas, which is the
 * only way to get a frame out of an encoded file. The clip is served from this
 * app's own origin (`/api/files/...`), so the canvas is not tainted and
 * `toDataURL` is allowed; if anything goes wrong the caller is told rather than
 * being handed a blank reference image.
 */
export function useLastFrame(): LastFrameState {
  const [extracting, setExtracting] = useState(false);

  const extract = useCallback(async (url: string) => {
    setExtracting(true);
    try {
      return await new Promise<string | null>((resolve) => {
        const video = document.createElement('video');
        video.muted = true;
        video.preload = 'auto';
        video.crossOrigin = 'anonymous';
        let settled = false;

        const finish = (value: string | null) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          video.removeAttribute('src');
          video.load();
          resolve(value);
        };

        const timer = window.setTimeout(() => finish(null), EXTRACT_TIMEOUT_MS);

        video.addEventListener('error', () => finish(null), { once: true });
        video.addEventListener(
          'loadeddata',
          () => {
            // A hair before the end: seeking exactly to `duration` can land past
            // the last decodable frame on some encoders.
            video.currentTime = Math.max(0, (video.duration || 0) - 0.05);
          },
          { once: true },
        );
        video.addEventListener(
          'seeked',
          () => {
            try {
              const canvas = document.createElement('canvas');
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
              const context = canvas.getContext('2d');
              if (!context || !canvas.width || !canvas.height) {
                finish(null);
                return;
              }
              context.drawImage(video, 0, 0, canvas.width, canvas.height);
              finish(canvas.toDataURL('image/jpeg', 0.85));
            } catch {
              // A tainted canvas or an unsupported surface — report, don't guess.
              finish(null);
            }
          },
          { once: true },
        );

        video.src = url;
        video.load();
      });
    } finally {
      setExtracting(false);
    }
  }, []);

  return { extracting, extract };
}
