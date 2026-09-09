import { useState } from 'react';
import { Mic, Volume2, X, Download, Trash2, Tag as TagIcon } from 'lucide-react';
import { useAudioStore } from '@/stores/audioStore';
import { downloadAudio } from '../../hooks/useAudioPlayback';
import { StarButton } from '../shared/StarButton';
import { CopyButton } from '../shared/CopyButton';

/** Detail sidebar for the selected history result. Owns the tag input state. */
export function ResultDetail() {
  const selectedResult = useAudioStore((s) => s.selectedResult);
  const setSelectedResult = useAudioStore((s) => s.setSelectedResult);
  const removeFromHistory = useAudioStore((s) => s.removeFromHistory);
  const getTags = useAudioStore((s) => s.getTags);
  const addTag = useAudioStore((s) => s.addTag);
  const removeTag = useAudioStore((s) => s.removeTag);
  const [tagInput, setTagInput] = useState('');

  if (!selectedResult) return null;

  const data = selectedResult.data;
  const isTranscription = selectedResult.type === 'transcription';
  const audioUrl = !isTranscription ? selectedResult.data.audioUrl : undefined;

  const handleTagAdd = () => {
    if (tagInput.trim()) {
      addTag(data.id, tagInput.trim());
      setTagInput('');
    }
  };

  return (
    <div className="orch-card" style={{ height: 'fit-content' }}>
      <div className="orch-card-header">
        <div className="orch-card-title">{isTranscription ? <Mic size={14} /> : <Volume2 size={14} />}Details</div>
        <button className="orch-btn xs ghost" onClick={() => setSelectedResult(null)}><X size={12} /></button>
      </div>
      <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <p style={{ fontSize: 13, lineHeight: 1.5 }}>{data.text}</p>
        {audioUrl && <audio src={audioUrl} controls style={{ width: '100%', height: 40 }} />}
        <div style={{ fontSize: 12, color: 'var(--text-2)' }}>
          {selectedResult.type === 'transcription'
            ? <>Duration: {selectedResult.data.duration.toFixed(1)}s · File: {selectedResult.data.audioFileName}{selectedResult.data.language && <> · Language: {selectedResult.data.language}</>}</>
            : <>Duration: {selectedResult.data.duration.toFixed(1)}s · Voice: {selectedResult.data.voice}</>}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <StarButton id={data.id} className="orch-btn xs" />
          <CopyButton text={data.text} id={data.id} variant="button" />
          {audioUrl && (
            <button className="orch-btn xs" onClick={() => downloadAudio(audioUrl, `speech-${data.id.slice(0, 8)}.wav`)}>
              <Download size={12} />Download
            </button>
          )}
          <button
            className="orch-btn xs"
            style={{ color: 'var(--red)' }}
            onClick={() => { removeFromHistory(data.id); setSelectedResult(null); }}
          >
            <Trash2 size={12} />Delete
          </button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)' }}>Tags</span>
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
