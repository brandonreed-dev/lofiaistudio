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
    [images, searchQuery, sortBy, showStarsOnly, isStarred, getTags]
  );

  const handleClearAll = () => {
    clearImages();
    setSelectedHistoryImage(null);
    pushToast('Image history cleared');
  };

  return (
    <div className="orch-grid" style={{ gridTemplateColumns: selectedHistoryImage ? '1fr 320px' : '1fr', gap: 14 }}>
      <div className="orch-card">
        <HistoryToolbar onClearAll={handleClearAll} />
        <div className="orch-list">
          {filteredAndSortedImages.length === 0 ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>
              {searchQuery ? 'No images match your search.' : 'No images generated yet. Go to the Generator tab to create some.'}
            </div>
          ) : filteredAndSortedImages.map((image) => (
            <HistoryRow
              key={image.id}
              image={image}
              selected={selectedHistoryImage?.id === image.id}
              onSelect={setSelectedHistoryImage}
            />
          ))}
        </div>
      </div>
      <ResultDetail onLoadImageConfig={onLoadImageConfig} />
    </div>
  );
}
