import { Download, RotateCcw, Star } from 'lucide-react';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaProps } from '@/lib/studioUrl';
import { useImageStore, type GeneratedImage } from '@/stores/imageStore';
import type { ImageActions } from '../../hooks/useImageActions';

interface ImageCardProps {
  image: GeneratedImage;
  actions: ImageActions;
  /** Optional line under the tile (the history grid's prompt). */
  caption?: string;
}

const OVERLAY_BUTTON =
  'pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-md bg-white/25 px-2 py-1 text-[11.5px] font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/40';

/**
 * One image tile, shared by the generator's results and the history grid so the
 * two cannot drift apart. It owns nothing: the star comes from the store, the
 * lightbox target is store state, and the rest of the actions come from
 * `useImageActions`, so a tile stays presentation.
 *
 * The overlay sits above the media, so it stays transparent to clicks and only
 * the controls themselves take them — otherwise the corner would swallow clicks
 * meant for the tile. The controls fade in on hover *and* on keyboard focus.
 */
export function ImageCard({ image, actions, caption }: ImageCardProps) {
  const isStarred = useImageStore((s) => s.isStarred);
  const toggleStar = useImageStore((s) => s.toggleStar);
  const setSelectedImage = useImageStore((s) => s.setSelectedImage);
  const starred = isStarred(image.id);
  const width = image.params.width ?? 1;
  const height = image.params.height ?? 1;
  const origin = getStudioOrigin();

  return (
    <figure className="group m-0 min-w-0">
      <div
        className="relative overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-3)]"
        style={{ aspectRatio: `${width} / ${height}` }}
      >
        <button
          type="button"
          className="block h-full w-full cursor-zoom-in"
          onClick={() => setSelectedImage(image)}
          aria-label={`Open image: ${image.prompt || 'untitled'}`}
        >
          <img {...studioMediaProps(origin, image.url)} alt="" className="h-full w-full object-cover" />
        </button>

        <button
          type="button"
          onClick={() => toggleStar(image.id)}
          aria-pressed={starred}
          aria-label={starred ? 'Remove from favourites' : 'Add to favourites'}
          title={starred ? 'Remove from favourites' : 'Add to favourites'}
          className={`absolute right-1.5 top-1.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-md bg-black/45 text-white transition-opacity focus-visible:opacity-100 ${
            starred ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          <Star size={14} fill={starred ? 'currentColor' : 'none'} />
        </button>

        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-1 bg-gradient-to-t from-black/75 to-transparent p-1.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <button type="button" className={OVERLAY_BUTTON} onClick={() => actions.useAsReference(image)}>
            Use as ref
          </button>
          <button type="button" className={OVERLAY_BUTTON} onClick={() => actions.makeVariation(image)}>
            <RotateCcw size={11} />
            Variation
          </button>
          <button
            type="button"
            className={OVERLAY_BUTTON}
            onClick={() => actions.download(image)}
            title="Download"
            aria-label={`Download image: ${image.prompt || 'untitled'}`}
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
