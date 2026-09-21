import { useState } from 'react';
import { Download, RotateCcw, X, Tag as TagIcon } from 'lucide-react';
import { useVideoStore, type GeneratedVideo } from '@/stores/videoStore';
import { downloadVideo } from '../../hooks/useVideoDownloads';
import { StarButton } from '../shared/StarButton';

/** Detail sidebar for the selected history result. Owns the tag input state. */
export function ResultDetail({ onLoadVideoConfig }: { onLoadVideoConfig: (video: GeneratedVideo) => void }) {
  const selectedResult = useVideoStore((s) => s.selectedResult);
  const setSelectedResult = useVideoStore((s) => s.setSelectedResult);
  const removeFromHistory = useVideoStore((s) => s.removeFromHistory);
  const getTags = useVideoStore((s) => s.getTags);
  const addTag = useVideoStore((s) => s.addTag);
  const removeTag = useVideoStore((s) => s.removeTag);
  const [tagInput, setTagInput] = useState('');

  if (!selectedResult) return null;

  const data = selectedResult.data;

  const handleTagAdd = () => {
    if (!tagInput.trim()) return;
    addTag(data.id, tagInput.trim());
    setTagInput('');
  };

  return (
    <div className="orch-card" style={{ height: 'fit-content' }}>
      <div className="orch-card-header">
        <div className="orch-card-title">Details</div>
        <button className="orch-btn xs ghost" onClick={() => setSelectedResult(null)}><X size={12} /></button>
      </div>
      <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <video src={data.url} controls style={{ width: '100%', borderRadius: 8 }} />
        <div style={{ fontSize: 12, color: 'var(--text-2)' }}>{data.prompt}</div>
        <div style={{ display: 'flex', gap: 6 }}>
          <StarButton id={data.id} className="orch-btn xs" />
          <button className="orch-btn xs" onClick={() => onLoadVideoConfig(data)}>
            <RotateCcw size={12} />Reuse
          </button>
          <button className="orch-btn xs" onClick={() => downloadVideo(data.url, `video-${data.id.slice(0, 8)}.mp4`)}>
            <Download size={12} />Download
          </button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 600 }}>Tags</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {getTags(data.id).map((tag) => (
              <span key={tag} className="orch-chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                {tag}
                <button className="orch-icon-btn" style={{ width: 16, height: 16 }} onClick={() => removeTag(data.id, tag)}><X size={10} /></button>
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
