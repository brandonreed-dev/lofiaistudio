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
    <div className="orch-card" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
      <div className="orch-card-header">
        <div className="orch-card-title"><ImageIcon size={14} />Results</div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          {images.some((img) => isStarred(img.id)) && (
            <button className={`orch-btn xs${showStarsOnly ? '' : ' ghost'}`} onClick={() => setShowStarsOnly(!showStarsOnly)}><Star size={12} />Starred</button>
          )}
          {images.length > 0 && (
            <>
              <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{images.length} image{images.length !== 1 ? 's' : ''}</span>
              <button className="orch-btn xs ghost" onClick={() => void batchDownloadImages(visible, pushToast)}><Download size={12} />Batch</button>
            </>
          )}
        </div>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
        {visible.length === 0 ? (
          <div style={{ textAlign: 'center', color: 'var(--text-2)', padding: 40 }}>
            <ImageIcon size={40} style={{ opacity: 0.3, marginBottom: 12 }} />
            <p style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>No images generated yet</p>
            <p style={{ fontSize: 13 }}>Enter a prompt and click Generate</p>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 10 }}>
            {visible.map((image) => (
              <div
                key={image.id}
                style={{ aspectRatio: '1', borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border-c)', background: 'var(--bg-3)', cursor: 'pointer', position: 'relative' }}
                onClick={() => setSelectedImage(image)}
              >
                <img src={image.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                <div style={{ position: 'absolute', top: 6, right: 6, display: 'flex', gap: 4 }}>
                  <StarButton id={image.id} />
                  <button
                    className="orch-icon-btn"
                    title="Load prompt/params into generator"
                    style={{ width: 24, height: 24, background: 'rgba(0,0,0,0.5)', color: '#fff' }}
                    onClick={(e) => { e.stopPropagation(); onLoadImageConfig(image); }}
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
