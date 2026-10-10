import { useMemo } from 'react';
import { useImageStore, type GeneratedImage } from '@/stores/imageStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { filterAndSortImages } from '../../imageHistoryFilter';
import { HistoryToolbar } from './HistoryToolbar';
import { HistoryRow } from './HistoryRow';
import { ResultDetail } from './ResultDetail';

/**
 * History tab: generation history list + detail sidebar. Shared slices
 * (star/filter/search) exist in the store already.
 */
export function ImageHistoryTab({ onLoadImageConfig }: { onLoadImageConfig: (image: GeneratedImage) => void }) {
  const images = useImageStore((s) => s.images);
  const isStarred = useImageStore((s) => s.isStarred);
  const getTags = useImageStore((s) => s.getTags);
  const showStarsOnly = useImageStore((s) => s.showStarsOnly);
  const searchQuery = useImageStore((s) => s.searchQuery);
  const sortBy = useImageStore((s) => s.sortBy);
  const selectedHistoryImage = useImageStore((s) => s.selectedHistoryImage);
  const setSelectedHistoryImage = useImageStore((s) => s.setSelectedHistoryImage);
  const clearImages = useImageStore((s) => s.clearImages);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const filteredAndSortedImages = useMemo(
    () => filterAndSortImages(images, { searchQuery, sortBy, showStarsOnly, isStarred, getTags }),
    [images, searchQuery, sortBy, showStarsOnly, isStarred, getTags],
  );

  const handleClearAll = () => {
    clearImages();
    setSelectedHistoryImage(null);
    pushToast('Image history cleared');
  };

  return (
    <div className={`grid gap-3.5 ${selectedHistoryImage ? 'grid-cols-[1fr_320px]' : ''}`}>
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
        <HistoryToolbar onClearAll={handleClearAll} />
        <div className="flex flex-col">
          {filteredAndSortedImages.length === 0 ? (
            <div className="p-8 text-center text-[var(--text-2)]">
              {searchQuery
                ? 'No images match your search.'
                : 'No images generated yet. Go to the Generator tab to create some.'}
            </div>
          ) : (
            filteredAndSortedImages.map((image) => (
              <HistoryRow
                key={image.id}
                image={image}
                selected={selectedHistoryImage?.id === image.id}
                onSelect={setSelectedHistoryImage}
              />
            ))
          )}
        </div>
      </div>
      <ResultDetail onLoadImageConfig={onLoadImageConfig} />
    </div>
  );
}
