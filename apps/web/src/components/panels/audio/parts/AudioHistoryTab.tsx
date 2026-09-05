import type { AudioResult, SortOption, SavedAudioConfig } from '@/stores/audioStore';
import {
  FileAudio, Star, Search, ArrowUpDown, Play, Pause, Download, Trash2,
  Copy, Check, Save, FileText, Mic, Volume2, Tag as TagIcon, X, Copy as CopyIcon,
} from 'lucide-react';

interface AudioHistoryTabProps {
  history: AudioResult[];
  filteredAndSortedHistory: AudioResult[];
  selectedResult: AudioResult | null;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  sortBy: SortOption;
  setSortBy: (s: SortOption) => void;
  showStarsOnly: boolean;
  setShowStarsOnly: (v: boolean) => void;
  savedConfigs: SavedAudioConfig[];
  promptTemplates: Array<{ id: string; name: string; text: string }>;
  tagInput: string;
  setTagInput: (v: string) => void;
  copiedId: string | null;
  currentlyPlaying: string | null;
  toggleStar: (id: string) => void;
  isStarred: (id: string) => boolean;
  getTags: (id: string) => string[];
  togglePlayback: (url: string, id: string) => void;
  copyToClipboard: (text: string, id: string) => void;
  downloadAudio: (url: string, filename: string) => void;
  handleExportMetadata: () => void;
  handleBatchDownload: () => void;
  handleClearHistory: () => void;
  removeFromHistory: (id: string) => void;
  handleTagAdd: (id: string) => void;
  handleTagRemove: (id: string, tag: string) => void;
  setSelectedResult: (r: AudioResult | null) => void;
  handleLoadConfig: (config: SavedAudioConfig) => void;
  deleteConfig: (id: string) => void;
  deletePromptTemplate: (id: string) => void;
  setText: (t: string) => void;
  setMode: (m: 'stt' | 'tts') => void;
  setTab: (t: string) => void;
}

export function AudioHistoryTab(props: AudioHistoryTabProps) {
  const {
    history, filteredAndSortedHistory, selectedResult,
    searchQuery, setSearchQuery, sortBy, setSortBy,
    showStarsOnly, setShowStarsOnly,
    savedConfigs, promptTemplates,
    tagInput, setTagInput, copiedId, currentlyPlaying,
    toggleStar, isStarred, getTags, togglePlayback, copyToClipboard, downloadAudio,
    handleExportMetadata, handleBatchDownload, handleClearHistory, removeFromHistory,
    handleTagAdd, handleTagRemove, setSelectedResult,
    handleLoadConfig, deleteConfig, deletePromptTemplate,
    setText, setMode, setTab,
  } = props;

  return (
    <div className="orch-grid" style={{ gridTemplateColumns: selectedResult ? '1fr 320px' : '1fr', gap: 14 }}>
      <div className="orch-card">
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
              <select className="orch-select" value={sortBy} onChange={(e) => setSortBy(e.target.value as SortOption)}>
                <option value="newest">Newest</option>
                <option value="oldest">Oldest</option>
                <option value="duration-asc">Duration ↑</option>
                <option value="duration-desc">Duration ↓</option>
              </select>
            </div>
          </div>
        )}
        <div className="orch-list">
          {filteredAndSortedHistory.length === 0 ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>
              {searchQuery ? 'No results match your search.' : 'No audio history yet. Go to the Generator tab to create some.'}
            </div>
          ) : filteredAndSortedHistory.map((r) => {
            const id = r.data.id;
            const isTranscription = r.type === 'transcription';
            return (
              <div key={id} className={`orch-row${selectedResult?.data.id === id ? ' selected' : ''}`} onClick={() => setSelectedResult(r)}>
                <div className="orch-row-icon">{isTranscription ? <Mic size={14} /> : <Volume2 size={14} />}</div>
                <div className="orch-row-main">
                  <div className="orch-row-title">{r.data.text.slice(0, 80)}{r.data.text.length > 80 ? '...' : ''}</div>
                  <div className="orch-row-sub">
                    {r.data.duration.toFixed(1)}s · {isTranscription ? r.data.audioFileName : r.data.voice}
                    {isTranscription && r.data.language && <> · {r.data.language}</>}
                  </div>
                  {getTags(id).length > 0 && (
                    <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                      {getTags(id).map((tag) => (<span key={tag} className="orch-chip">{tag}</span>))}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  {!isTranscription && (r.data as any).audioUrl && (
                    <button className="orch-icon-btn" onClick={(e) => { e.stopPropagation(); togglePlayback((r.data as any).audioUrl, id); }}>{currentlyPlaying === id ? <Pause size={12} /> : <Play size={12} />}</button>
                  )}
                  <button className="orch-icon-btn" onClick={(e) => { e.stopPropagation(); toggleStar(id); }}><Star size={12} fill={isStarred(id) ? 'currentColor' : 'none'} /></button>
                  <button className="orch-icon-btn" onClick={(e) => { e.stopPropagation(); copyToClipboard(r.data.text, id); }}>{copiedId === id ? <Check size={12} style={{ color: 'var(--green)' }} /> : <Copy size={12} />}</button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Detail Sidebar */}
      {selectedResult && (
        <div className="orch-card" style={{ height: 'fit-content' }}>
          <div className="orch-card-header">
            <div className="orch-card-title">{selectedResult.type === 'transcription' ? <Mic size={14} /> : <Volume2 size={14} />}Details</div>
            <button className="orch-btn xs ghost" onClick={() => setSelectedResult(null)}><X size={12} /></button>
          </div>
          <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ fontSize: 13, lineHeight: 1.5 }}>{selectedResult.data.text}</p>
            {'audioUrl' in selectedResult.data && (selectedResult.data as any).audioUrl && (
              <audio src={(selectedResult.data as any).audioUrl} controls style={{ width: '100%', height: 40 }} />
            )}
            <div style={{ fontSize: 12, color: 'var(--text-2)' }}>
              {selectedResult.type === 'transcription'
                ? <>Duration: {selectedResult.data.duration.toFixed(1)}s · File: {selectedResult.data.audioFileName}{selectedResult.data.language && <> · Language: {selectedResult.data.language}</>}</>
                : <>Duration: {selectedResult.data.duration.toFixed(1)}s · Voice: {(selectedResult.data as any).voice}</>}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="orch-btn xs" onClick={() => toggleStar(selectedResult.data.id)}><Star size={12} fill={isStarred(selectedResult.data.id) ? 'currentColor' : 'none'} /></button>
              <button className="orch-btn xs" onClick={() => copyToClipboard(selectedResult.data.text, selectedResult.data.id)}>{copiedId === selectedResult.data.id ? <Check size={12} /> : <Copy size={12} />} Copy</button>
              {'audioUrl' in selectedResult.data && (selectedResult.data as any).audioUrl && (
                <button className="orch-btn xs" onClick={() => downloadAudio((selectedResult.data as any).audioUrl, `speech-${selectedResult.data.id.slice(0, 8)}.wav`)}><Download size={12} />Download</button>
              )}
              <button className="orch-btn xs" style={{ color: 'var(--red)' }} onClick={() => { removeFromHistory(selectedResult.data.id); setSelectedResult(null); }}><Trash2 size={12} />Delete</button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)' }}>Tags</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {getTags(selectedResult.data.id).map((tag) => (
                  <span key={tag} className="orch-chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    {tag}
                    <button className="orch-icon-btn" style={{ width: 16, height: 16 }} onClick={() => handleTagRemove(selectedResult.data.id, tag)}><X size={10} /></button>
                  </span>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <input className="orch-input" placeholder="Add tag..." value={tagInput} onChange={(e) => setTagInput(e.target.value)} style={{ flex: 1 }} />
                <button className="orch-btn xs" onClick={() => handleTagAdd(selectedResult.data.id)}><TagIcon size={12} /></button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}