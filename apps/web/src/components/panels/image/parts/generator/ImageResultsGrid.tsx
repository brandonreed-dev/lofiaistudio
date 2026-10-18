import { Download, Star } from 'lucide-react';
import { defined } from '@lofiaistudio/shared';
import { useImageStore } from '@/stores/imageStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { ImageActions } from '../../hooks/useImageActions';
import { batchDownloadImages } from '../../hooks/useImageDownloads';
import { ImageCard } from '../shared/ImageCard';
import { ImageEmptyState } from './ImageEmptyState';
import { ImageGeneratingTile } from './ImageGeneratingTile';

interface ImageResultsGridProps {
  actions: ImageActions;
  /** The empty state's starter cards fill the prompt box. */
  onPickExample: (prompt: string) => void;
}

const TOOL_BUTTON =
  'inline-flex cursor-pointer items-center gap-1 rounded-md border border-transparent bg-transparent px-2 py-1 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]';

/**
 * The generator's result area: the empty state, the in-flight tile and the grid
 * of rendered images. It replaces the old card-wrapped gallery so the mock's
 * full-width grid fits, and keeps the gallery's capabilities — the starred
 * filter and batch download — as a compact row above it.
 */
export function ImageResultsGrid({ actions, onPickExample }: ImageResultsGridProps) {
  const images = useImageStore((s) => s.images);
  const isGenerating = useImageStore((s) => s.isGenerating);
  const params = useImageStore((s) => s.params);
  const isStarred = useImageStore((s) => s.isStarred);
  const showStarsOnly = useImageStore((s) => s.showStarsOnly);
  const setShowStarsOnly = useImageStore((s) => s.setShowStarsOnly);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  if (images.length === 0 && !isGenerating) return <ImageEmptyState onPick={onPickExample} />;

  const starredCount = images.filter((image) => isStarred(image.id)).length;
  const visible = showStarsOnly ? images.filter((image) => isStarred(image.id)) : images;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-2)]">
        <span>
          {visible.length} image{visible.length === 1 ? '' : 's'}
        </span>
        {starredCount > 0 && (
          <button
            type="button"
            aria-pressed={showStarsOnly}
            onClick={() => setShowStarsOnly(!showStarsOnly)}
            className={
              showStarsOnly
                ? 'inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-1 text-xs font-semibold text-[var(--text-0)]'
                : TOOL_BUTTON
            }
          >
            <Star size={12} />
            Starred
          </button>
        )}
        <span className="flex-1" />
        <button
          type="button"
          className={TOOL_BUTTON}
          disabled={visible.length === 0}
          onClick={() => void batchDownloadImages(visible, pushToast)}
        >
          <Download size={12} />
          Batch
        </button>
      </div>

      {visible.length === 0 ? (
        <p className="py-8 text-center text-xs text-[var(--text-2)]">No starred images yet.</p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] items-start gap-3">
          {isGenerating && (
            <ImageGeneratingTile
              {...defined('width', params.width)}
              {...defined('height', params.height)}
              total={params.batchSize || 1}
            />
          )}
          {visible.map((image) => (
            <ImageCard key={image.id} image={image} actions={actions} />
          ))}
        </div>
      )}
    </div>
  );
}
