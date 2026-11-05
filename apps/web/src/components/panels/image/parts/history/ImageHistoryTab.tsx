import { useMemo } from 'react';
import { useImageStore } from '@/stores/imageStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { ImageActions } from '../../hooks/useImageActions';
import { filterAndSortImages } from '../../imageHistoryFilter';
import { formatSize } from '../../imageParamsHelpers';
import { ImageCard } from '../shared/ImageCard';
import { HistoryToolbar } from './HistoryToolbar';
import { useProjectScope } from '../../../shared/useProjectScope';

/**
 * History tab: the same toolbar as before (search, sort, starred filter, batch
 * download, clear all) over a grid of the shared {@link ImageCard} tiles, which
 * is the mock's layout. The old row list and its inline detail card are gone —
 * the lightbox is where an image is inspected now, and it is reachable from the
 * generator too.
 */
export function ImageHistoryTab({ actions }: { actions: ImageActions }) {
  const images = useImageStore((s) => s.images);
  const isStarred = useImageStore((s) => s.isStarred);
  const getTags = useImageStore((s) => s.getTags);
  const showStarsOnly = useImageStore((s) => s.showStarsOnly);
  const searchQuery = useImageStore((s) => s.searchQuery);
  const sortBy = useImageStore((s) => s.sortBy);
  const clearImages = useImageStore((s) => s.clearImages);
  const setSelectedImage = useImageStore((s) => s.setSelectedImage);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const { isVisible, effectiveScopeId, label } = useProjectScope();

  /**
   * The gallery the scope allows.
   *
   * An image is stamped with the project that produced it, so this is what makes the picker mean
   * something; the count in the toolbar and the grid both read the same list.
   */
  const scoped = useMemo(() => images.filter((image) => isVisible(image)), [images, isVisible]);

  const results = useMemo(
    () => filterAndSortImages(scoped, { searchQuery, sortBy, showStarsOnly, isStarred, getTags }),
    [scoped, searchQuery, sortBy, showStarsOnly, isStarred, getTags],
  );

  const handleClearAll = () => {
    clearImages();
    setSelectedImage(null);
    pushToast('Image history cleared');
  };

  return (
    <div className="flex flex-col gap-3.5">
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
        <HistoryToolbar onClearAll={handleClearAll} />
      </div>

      {results.length === 0 ? (
        <p className="py-10 text-center text-[13px] text-[var(--text-2)]">
          {searchQuery
            ? 'No images match your search.'
            : effectiveScopeId && scoped.length === 0 && images.length > 0
              ? `No images in ${label}. An image belongs to the project it was generated in; the rest are in Internal.`
              : images.length > 0
                ? 'No images match the starred filter.'
                : 'No images yet — generate one in the Generator tab.'}
        </p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] items-start gap-3">
          {results.map((image) => (
            <ImageCard
              key={image.id}
              image={image}
              actions={actions}
              caption={`${image.prompt || 'untitled'} · ${formatSize(image.params)}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
