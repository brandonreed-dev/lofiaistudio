import { useState } from 'react';
import { Download, RotateCcw, X, Tag as TagIcon } from 'lucide-react';
import { useImageStore, type GeneratedImage } from '@/stores/imageStore';
import { downloadImage } from '../../hooks/useImageDownloads';
import { StarButton } from '../shared/StarButton';

/** Detail sidebar for the selected history image. Owns the tag input state. */
export function ResultDetail({ onLoadImageConfig }: { onLoadImageConfig: (image: GeneratedImage) => void }) {
  const selectedHistoryImage = useImageStore((s) => s.selectedHistoryImage);
  const setSelectedHistoryImage = useImageStore((s) => s.setSelectedHistoryImage);
  const getTags = useImageStore((s) => s.getTags);
  const addTag = useImageStore((s) => s.addTag);
  const removeTag = useImageStore((s) => s.removeTag);
  const [tagInput, setTagInput] = useState('');

  if (!selectedHistoryImage) return null;

  const handleTagAdd = () => {
    if (!tagInput.trim()) return;
    addTag(selectedHistoryImage.id, tagInput.trim());
    setTagInput('');
  };

  return (
    <div className="orch-card" style={{ height: 'fit-content' }}>
      <div className="orch-card-header">
        <div className="orch-card-title">Details</div>
        <button className="orch-btn xs ghost" onClick={() => setSelectedHistoryImage(null)}><X size={12} /></button>
      </div>
      <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <img src={selectedHistoryImage.url} alt="" style={{ width: '100%', borderRadius: 8, objectFit: 'contain', maxHeight: 300, background: 'var(--bg-3)' }} />
        <div style={{ fontSize: 12, color: 'var(--text-2)' }}>{selectedHistoryImage.prompt}</div>
        <div style={{ fontSize: 11, color: 'var(--text-3)' }}>
          {selectedHistoryImage.params.width}x{selectedHistoryImage.params.height} * Steps: {selectedHistoryImage.params.steps} * CFG: {selectedHistoryImage.params.cfgScale} * Sampler: {selectedHistoryImage.params.sampler}
          {selectedHistoryImage.seed != null && ` * Seed: ${selectedHistoryImage.seed}`}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <StarButton id={selectedHistoryImage.id} className="orch-btn xs" />
          <button className="orch-btn xs" onClick={() => void downloadImage(selectedHistoryImage.url, `image-${selectedHistoryImage.id.slice(0, 8)}.png`)}>
            <Download size={12} />Download
          </button>
          <button className="orch-btn xs" onClick={() => onLoadImageConfig(selectedHistoryImage)}>
            <RotateCcw size={12} />Load Config
          </button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)' }}>Tags</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {getTags(selectedHistoryImage.id).map((tag) => (
              <span key={tag} className="orch-chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                {tag}
                <button className="orch-icon-btn" style={{ width: 16, height: 16 }} onClick={() => removeTag(selectedHistoryImage.id, tag)}><X size={10} /></button>
              </span>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            <input className="orch-input" placeholder="Add tag..." value={tagInput} onChange={(e) => setTagInput(e.target.value)} style={{ flex: 1 }} />
            <button className="orch-btn xs" onClick={handleTagAdd}><TagIcon size={12} /></button>
          </div>
        </div>
      </div>
    </div>
  );
}
