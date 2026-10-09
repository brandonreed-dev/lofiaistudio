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
        <button className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]" onClick={() => setSelectedHistoryImage(null)}><X size={14} /></button>
      </div>
      <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <img src={selectedHistoryImage.url} alt="" style={{ width: '100%', borderRadius: 8, objectFit: 'contain', maxHeight: 300, background: 'var(--bg-3)' }} />
        <div style={{ fontSize: 12, color: 'var(--text-2)' }}>{selectedHistoryImage.prompt}</div>
        <div style={{ fontSize: 11, color: 'var(--text-3)' }}>
          {selectedHistoryImage.params.width}x{selectedHistoryImage.params.height} * Steps: {selectedHistoryImage.params.steps} * CFG: {selectedHistoryImage.params.cfgScale} * Sampler: {selectedHistoryImage.params.sampler}
          {selectedHistoryImage.seed != null && ` * Seed: ${selectedHistoryImage.seed}`}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <StarButton id={selectedHistoryImage.id} className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors" />
          <button className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors" onClick={() => void downloadImage(selectedHistoryImage.url, `image-${selectedHistoryImage.id.slice(0, 8)}.png`)}>
            <Download size={12} />Download
          </button>
          <button className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors" onClick={() => onLoadImageConfig(selectedHistoryImage)}>
            <RotateCcw size={12} />Load Config
          </button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)' }}>Tags</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {getTags(selectedHistoryImage.id).map((tag) => (
              <span key={tag} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-1)]">
                {tag}
                <button className="relative flex h-4 w-4 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors" onClick={() => removeTag(selectedHistoryImage.id, tag)}><X size={10} /></button>
              </span>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            <input className="orch-input" placeholder="Add tag..." value={tagInput} onChange={(e) => setTagInput(e.target.value)} style={{ flex: 1 }} />
            <button className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors" onClick={handleTagAdd}><TagIcon size={12} /></button>
          </div>
        </div>
      </div>
    </div>
  );
}
