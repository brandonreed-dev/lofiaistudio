import type { GeneratedImage } from '@/stores/imageStore';
import { useImageStore } from '@/stores/imageStore';

interface HistoryRowProps {
  image: GeneratedImage;
  selected: boolean;
  onSelect: (image: GeneratedImage) => void;
}

/** One history list row: thumbnail, prompt, params, tags, date. */
export function HistoryRow({ image, selected, onSelect }: HistoryRowProps) {
  const getTags = useImageStore((s) => s.getTags);

  return (
    <div
      className={`orch-row${selected ? ' active' : ''}`}
      style={{ cursor: 'pointer' }}
      onClick={() => onSelect(image)}
    >
      <div style={{ width: 48, height: 48, borderRadius: 6, overflow: 'hidden', flexShrink: 0, background: 'var(--bg-3)' }}>
        <img src={image.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </div>
      <div className="orch-row-main">
        <div className="orch-row-title" style={{ fontSize: 13 }}>{image.prompt.slice(0, 60)}{image.prompt.length > 60 ? '...' : ''}</div>
        <div className="orch-row-sub">{image.params.width}x{image.params.height} * Steps: {image.params.steps} * CFG: {image.params.cfgScale}{image.seed != null && ` * Seed: ${image.seed}`}</div>
        {getTags(image.id).length > 0 && (
          <div style={{ display: 'flex', gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
            {getTags(image.id).map((tag) => (<span key={tag} className="orch-chip" style={{ fontSize: 10 }}>{tag}</span>))}
          </div>
        )}
      </div>
      <div className="orch-row-meta" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>{new Date(image.timestamp).toLocaleDateString()}</div>
    </div>
  );
}
