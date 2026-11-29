import { useRef } from 'react';
import { Download, RotateCcw, Star } from 'lucide-react';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaProps } from '@/lib/studioUrl';
import { useVideoStore, type GeneratedVideo } from '@/stores/videoStore';
import type { VideoActions } from '../../hooks/useVideoActions';
import { clipDuration, formatClipDuration } from '../../videoParamsHelpers';

interface VideoCardProps {
  video: GeneratedVideo;
  actions: VideoActions;
  /** Optional line under the tile (the history grid's prompt). */
  caption?: string;
}

const OVERLAY_BUTTON =
  'pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-md bg-white/25 px-2 py-1 text-[11.5px] font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/40';

/**
 * One clip tile, shared by the generator's results and the history grid so the
 * two cannot drift apart. It owns nothing: the star comes from the store, the
 * lightbox target is store state, and the rest of the actions come from
 * `useVideoActions`, so a tile stays presentation.
 *
 * Hovering (or focusing) a tile previews the clip, muted so several tiles can
 * never fight over the audio device — the mock's hover preview, minus the sound.
 * The overlay sits above the media, so it stays transparent to clicks and only
 * the controls themselves take them; otherwise the corner would swallow clicks
 * meant for the tile.
 */
export function VideoCard({ video, actions, caption }: VideoCardProps) {
  const isStarred = useVideoStore((s) => s.isStarred);
  const toggleStar = useVideoStore((s) => s.toggleStar);
  const setSelectedVideo = useVideoStore((s) => s.setSelectedVideo);
  const videoRef = useRef<HTMLVideoElement>(null);
  const starred = isStarred(video.id);
  const width = video.params.width ?? 16;
  const height = video.params.height ?? 9;
  const seconds = video.duration || clipDuration(video.frames, video.params.fps);
  const origin = getStudioOrigin();

  /** `play()` is not implemented under jsdom and returns undefined there. */
  const startPreview = () => {
    const element = videoRef.current;
    if (!element) return;
    const played = element.play();
    if (played && typeof played.catch === 'function') played.catch(() => undefined);
  };

  const stopPreview = () => {
    const element = videoRef.current;
    if (!element) return;
    element.pause();
    element.currentTime = 0;
  };

  return (
    <figure className="group m-0 min-w-0">
      <div
        className="relative overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-black"
        style={{ aspectRatio: `${width} / ${height}` }}
      >
        <button
          type="button"
          className="block h-full w-full cursor-zoom-in"
          onClick={() => setSelectedVideo(video)}
          onMouseEnter={startPreview}
          onMouseLeave={stopPreview}
          onFocus={startPreview}
          onBlur={stopPreview}
          aria-label={`Open video: ${video.prompt || 'untitled'}`}
        >
          <video
            ref={videoRef}
            {...studioMediaProps(origin, video.url)}
            muted
            loop
            playsInline
            preload="metadata"
            className="h-full w-full object-cover"
          />
        </button>

        <button
          type="button"
          onClick={() => toggleStar(video.id)}
          aria-pressed={starred}
          aria-label={starred ? 'Remove from favourites' : 'Add to favourites'}
          title={starred ? 'Remove from favourites' : 'Add to favourites'}
          className={`absolute right-1.5 top-1.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-md bg-black/45 text-white transition-opacity focus-visible:opacity-100 ${
            starred ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          <Star size={14} fill={starred ? 'currentColor' : 'none'} />
        </button>

        <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded-md bg-black/60 px-1.5 py-px text-[11px] font-semibold text-white">
          {formatClipDuration(seconds)}
        </span>

        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-1 bg-gradient-to-t from-black/75 to-transparent p-1.5 pr-12 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <button type="button" className={OVERLAY_BUTTON} onClick={() => actions.reuseSettings(video)}>
            <RotateCcw size={11} />
            Reuse
          </button>
          <button type="button" className={OVERLAY_BUTTON} onClick={() => actions.makeVariation(video)}>
            Variation
          </button>
          <button
            type="button"
            className={OVERLAY_BUTTON}
            onClick={() => actions.download(video)}
            title="Download"
            aria-label={`Download video: ${video.prompt || 'untitled'}`}
          >
            <Download size={11} />
          </button>
        </div>
      </div>
      {caption && (
        <figcaption className="mt-1 truncate text-[11.5px] text-[var(--text-2)]" title={caption}>
          {caption}
        </figcaption>
      )}
    </figure>
  );
}
