import { SortOption } from '@/stores/videoStore';
import { Film, Star, Search, ArrowUpDown, Download, Trash2, Play, Pause, X, Tag as TagIcon } from 'lucide-react';
import type { VideoHistoryTabProps } from '../types';

export function VideoHistoryTab({
  history, filteredAndSortedHistory, selectedResult, setSelectedResult,
  searchQuery, setSearchQuery, sortBy, setSortBy, showStarsOnly, setShowStarsOnly,
  tagInput, setTagInput, toggleStar, isStarred, getTags, togglePlayback,
  downloadVideo, removeFromHistory, handleTagAdd, handleTagRemove, handleExportMetadata,
  handleBatchDownload, handleClearHistory,
}: VideoHistoryTabProps) {
  return (
    <div className="orch-grid" style={{ gridTemplateColumns: selectedResult ? '1fr 320px' : '1fr', gap: 14 }}>
      <div className="orch-card">
        <div className="orch-card-header">
          <div className="orch-card-title"><Film size={14} />Video History</div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {history.some((r) => isStarred(r.id)) && (<button className={'orch-btn xs' + (showStarsOnly ? '' : ' ghost')} onClick={() => setShowStarsOnly(!showStarsOnly)}><Star size={12} />Starred</button>)}
            {history.length > 0 && (<><button className="orch-btn xs ghost" onClick={handleBatchDownload}><Download size={12} />Batch</button><button className="orch-btn xs ghost" onClick={handleClearHistory}><Trash2 size={12} />Clear All</button></>)}
          </div>
        </div>
        {history.length > 0 && (
          <div style={{ padding: '8px 14px', borderBottom: '1px solid var(--border-c)', display: 'flex', gap: 8 }}>
            <div style={{ flex: 1, position: 'relative' }}>
              <Search size={12} style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-2)' }} />
              <input className="orch-input" style={{ paddingLeft: 28, width: '100%' }} placeholder="Search..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
            </div>
            <select className="orch-select" value={sortBy} onChange={(e) => setSortBy(e.target.value as SortOption)}>
              <option value="newest">Newest</option><option value="oldest">Oldest</option><option value="duration-asc">Duration asc</option><option value="duration-desc">Duration desc</option>
            </select>
          </div>
        )}
        <div className="orch-list">
          {filteredAndSortedHistory.length === 0 ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>{searchQuery ? 'No videos match your search.' : 'No videos generated yet.'}</div>
          ) : filteredAndSortedHistory.map((r) => {
            const id = r.id;
            return (
              <div key={id} className={'orch-row' + (selectedResult?.data.id === id ? ' active' : '')} style={{ cursor: 'pointer' }} onClick={() => setSelectedResult({ type: 'video', data: r })}>
                <div className="orch-row-icon"><Film size={14} /></div>
                <div className="orch-row-main"><div className="orch-row-title">{r.prompt.slice(0, 80)}{r.prompt.length > 80 ? '...' : ''}</div><div className="orch-row-sub">{r.duration.toFixed(1)}s</div></div>
                <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  {r.url && <button className="orch-icon-btn" onClick={(e) => { e.stopPropagation(); togglePlayback(r.url, id); }}>{selectedResult?.data.id === id ? <Pause size={12} /> : <Play size={12} />}</button>}
                  <button className="orch-icon-btn" onClick={(e) => { e.stopPropagation(); toggleStar(id); }}><Star size={12} fill={isStarred(id) ? 'currentColor' : 'none'} /></button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {selectedResult && (
        <div className="orch-card" style={{ height: 'fit-content' }}>
          <div className="orch-card-header"><div className="orch-card-title">Details</div><button className="orch-btn xs ghost" onClick={() => setSelectedResult(null)}><X size={12} /></button></div>
          <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <video src={selectedResult.data.url} controls style={{ width: '100%', borderRadius: 8 }} />
            <div style={{ fontSize: 12, color: 'var(--text-2)' }}>{selectedResult.data.prompt}</div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="orch-btn xs" onClick={() => toggleStar(selectedResult.data.id)}><Star size={12} fill={isStarred(selectedResult.data.id) ? 'currentColor' : 'none'} /></button>
              <button className="orch-btn xs" onClick={() => downloadVideo(selectedResult.data.url, 'video-' + selectedResult.data.id.slice(0, 8) + '.mp4')}><Download size={12} />Download</button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>Tags</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {getTags(selectedResult.data.id).map((tag) => (<span key={tag} className="orch-chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>{tag}<button className="orch-icon-btn" style={{ width: 16, height: 16 }} onClick={() => handleTagRemove(tag)}><X size={10} /></button></span>))}
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <input className="orch-input" placeholder="Add tag..." value={tagInput} onChange={(e) => setTagInput(e.target.value)} style={{ flex: 1 }} />
                <button className="orch-btn xs" onClick={handleTagAdd}><TagIcon size={12} /></button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
