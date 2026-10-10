import { Download, Image as ImageIcon, Star, RotateCcw } from 'lucide-react';
import { useImageStore, type GeneratedImage } from '@/stores/imageStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { batchDownloadImages } from '../../hooks/useImageDownloads';
import { StarButton } from '../shared/StarButton';

interface ResultsGalleryProps {
  onLoadImageConfig: (image: GeneratedImage) => void;
}

/**
 * Generated-images gallery (grid). Reads images + display state from the
 * store; owns nothing but the empty state.
 */
export function ResultsGallery({ onLoadImageConfig }: ResultsGalleryProps) {
  const images = useImageStore((s) => s.images);
  const setSelectedImage = useImageStore((s) => s.setSelectedImage);
  const isStarred = useImageStore((s) => s.isStarred);
  const showStarsOnly = useImageStore((s) => s.showStarsOnly);
  const setShowStarsOnly = useImageStore((s) => s.setShowStarsOnly);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const visible = showStarsOnly ? images.filter((img) => isStarred(img.id)) : images;

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors flex flex-1 flex-col">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          <ImageIcon size={14} />
          Results
        </div>
        <div className="flex items-center gap-1.5">
          {images.some((img) => isStarred(img.id)) && (
            <button
              className={
                showStarsOnly
                  ? 'inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors'
                  : 'inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]'
              }
              onClick={() => setShowStarsOnly(!showStarsOnly)}
            >
              <Star size={12} />
              Starred
            </button>
          )}
          {images.length > 0 && (
            <>
              <span className="text-xs text-[var(--text-2)]">
                {images.length} image{images.length !== 1 ? 's' : ''}
              </span>
              <button
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                onClick={() => void batchDownloadImages(visible, pushToast)}
              >
                <Download size={12} />
                Batch
              </button>
            </>
          )}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-3">
        {visible.length === 0 ? (
          <div className="p-10 text-center text-[var(--text-2)]">
            <ImageIcon size={40} className="mb-3 opacity-30" />
            <p className="mb-1 text-sm font-semibold">No images generated yet</p>
            <p className="text-[13px]">Enter a prompt and click Generate</p>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-2.5">
            {visible.map((image) => (
              <div
                key={image.id}
                className="relative aspect-square overflow-hidden rounded-lg border border-[var(--border-c)] bg-[var(--bg-3)]"
              >
                <button
                  type="button"
                  className="h-full w-full cursor-pointer"
                  onClick={() => setSelectedImage(image)}
                  aria-label={image.prompt || 'View image'}
                >
                  <img src={image.url} alt="" className="h-full w-full object-cover" />
                </button>
                {/*
                  The overlay sits above the media, so it stays transparent to
                  clicks and only the controls themselves take them -- otherwise
                  the corner would swallow clicks meant for the tile.
                */}
                <div className="pointer-events-none absolute right-1.5 top-1.5 flex gap-1">
                  <StarButton
                    id={image.id}
                    className="pointer-events-auto relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors"
                  />
                  <button
                    className="pointer-events-auto relative flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-black/50 text-white transition-colors"
                    title="Load prompt/params into generator"
                    onClick={() => onLoadImageConfig(image)}
                  >
                    <RotateCcw size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
