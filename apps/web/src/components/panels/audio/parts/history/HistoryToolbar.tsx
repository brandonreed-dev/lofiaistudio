import { FileAudio, Star, Search, ArrowUpDown, Download, Trash2 } from 'lucide-react';
import { useAudioStore, type AudioSortOption } from '@/stores/audioStore';
import { downloadAudio } from '../../hooks/useAudioPlayback';

/**
 * History card header + search/sort controls, and the bulk actions
 * (batch download, metadata export, clear all). Fully store-driven.
 */
export function HistoryToolbar() {
  const history = useAudioStore((s) => s.history);
  const isStarred = useAudioStore((s) => s.isStarred);
  const getTags = useAudioStore((s) => s.getTags);
  const showStarsOnly = useAudioStore((s) => s.showStarsOnly);
  const setShowStarsOnly = useAudioStore((s) => s.setShowStarsOnly);
  const searchQuery = useAudioStore((s) => s.searchQuery);
  const setSearchQuery = useAudioStore((s) => s.setSearchQuery);
  const sortBy = useAudioStore((s) => s.sortBy);
  const setSortBy = useAudioStore((s) => s.setSortBy);
  const clearHistory = useAudioStore((s) => s.clearHistory);
  const setSelectedResult = useAudioStore((s) => s.setSelectedResult);

  const targets = showStarsOnly ? history.filter((r) => isStarred(r.data.id)) : history;

  const handleBatchDownload = () => {
    for (const r of targets) {
      if (r.type === 'synthesis' && r.data.audioUrl) {
        downloadAudio(r.data.audioUrl, `speech-${r.data.id.slice(0, 8)}.wav`);
      }
    }
  };

  const handleExportMetadata = () => {
    if (targets.length === 0) return;
    const metadata = targets.map((r) => {
      const id = r.data.id;
      return {
        id,
        type: r.type,
        ...(r.type === 'transcription'
          ? { text: r.data.text, duration: r.data.duration, language: r.data.language, audioFileName: r.data.audioFileName }
          : { text: r.data.text, duration: r.data.duration, voice: r.data.voice }),
        tags: getTags(id),
        starred: isStarred(id),
        timestamp: r.data.timestamp,
      };
    });
    const blob = new Blob([JSON.stringify(metadata, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audio-metadata-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleClearHistory = () => {
    clearHistory();
    setSelectedResult(null);
  };

  return (
    <>
      <div className="orch-card-header">
        <div className="orch-card-title"><FileAudio size={14} />Audio History</div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          {history.some((r) => isStarred(r.data.id)) && (
            <button className={`orch-btn xs ${showStarsOnly ? '' : ' ghost'}`} onClick={() => setShowStarsOnly(!showStarsOnly)}><Star size={12} />Starred</button>
          )}
          {history.length > 0 && (
            <>
              <button className="orch-btn xs ghost" onClick={handleBatchDownload}><Download size={12} />Batch</button>
              <button className="orch-btn xs ghost" onClick={handleExportMetadata}><Download size={12} /></button>
              <button className="orch-btn xs ghost" onClick={handleClearHistory}><Trash2 size={12} />Clear All</button>
            </>
          )}
        </div>
      </div>
      {history.length > 0 && (
        <div style={{ padding: '8px 14px', borderBottom: '1px solid var(--border-c)', display: 'flex', gap: 8 }}>
          <div style={{ flex: 1, position: 'relative' }}>
            <Search size={12} style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-2)' }} />
            <input className="orch-input" style={{ paddingLeft: 28, width: '100%' }} placeholder="Search by text, model, or tag..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <ArrowUpDown size={12} style={{ color: 'var(--text-2)' }} />
            <select className="orch-select" value={sortBy} onChange={(e) => setSortBy(e.target.value as AudioSortOption)}>
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="duration-asc">Duration ↑</option>
              <option value="duration-desc">Duration ↓</option>
            </select>
          </div>
        </div>
      )}
    </>
  );
}
