import { SortOption, SavedImageConfig } from '@/stores/imageStore';
import { Image as ImageIcon, Star, Search, ArrowUpDown, Download, Trash2, Copy, Check, Save, FileText, X, Tag as TagIcon } from 'lucide-react';
import type { ImageHistoryTabProps } from '../types';

export function ImageHistoryTab({
  images, filteredAndSortedImages, selectedHistoryImage, setSelectedHistoryImage,
  searchQuery, setSearchQuery, sortBy, setSortBy,
  showStarsOnly, setShowStarsOnly, savedConfigs, promptTemplates,
  tagInput, setTagInput, toggleStar, isStarred, getTags,
  handleBatchDownload, handleExportMetadata, handleLoadConfig, deleteConfig, deletePromptTemplate,
  clearImages, handleTagAdd, handleTagRemove, pushToast, downloadImage,
  viewMode, density, getGridTemplateColumns,
}: ImageHistoryTabProps) {
  return (
    <div className="orch-grid" style={{ gridTemplateColumns: selectedHistoryImage ? '1fr 320px' : '1fr', gap: 14 }}>
      <div className="orch-card">
        <div className="orch-card-header">
          <div className="orch-card-title"><ImageIcon size={14} />Image History</div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {images.some((img: any) => isStarred(img.id)) && (
              <button className={'orch-btn xs' + (showStarsOnly ? '' : ' ghost')} onClick={() => setShowStarsOnly(!showStarsOnly)}><Star size={12} />Starred</button>
            )}
            {images.length > 0 && (
              <>
                <button className="orch-btn xs ghost" onClick={handleBatchDownload}><Download size={12} />Batch</button>
                <button className="orch-btn xs ghost" onClick={() => { clearImages(); setSelectedHistoryImage(null); }}><Trash2 size={12} />Clear All</button>
              </>
            )}
          </div>
        </div>
        {images.length > 0 && (
          <div style={{ padding: '8px 14px', borderBottom: '1px solid var(--border-c)', display: 'flex', gap: 8 }}>
            <div style={{ flex: 1, position: 'relative' }}>
              <Search size={12} style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-2)' }} />
              <input className="orch-input" style={{ paddingLeft: 28, width: '100%' }} placeholder="Search by prompt or tag..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
            </div>
            <select className="orch-select" value={sortBy} onChange={(e) => setSortBy(e.target.value as SortOption)}>
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="seed-asc">Seed asc</option>
              <option value="seed-desc">Seed desc</option>
              <option value="resolution-asc">Resolution asc</option>
              <option value="resolution-desc">Resolution desc</option>
            </select>
          </div>
        )}
        <div className="orch-list">
          {filteredAndSortedImages.length === 0 ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>
              {searchQuery ? 'No images match your search.' : 'No images generated yet. Go to the Generator tab to create some.'}
            </div>
          ) : filteredAndSortedImages.map((img: any) => (
            <div key={img.id} className={'orch-row' + (selectedHistoryImage?.id === img.id ? ' active' : '')} style={{ cursor: 'pointer' }} onClick={() => setSelectedHistoryImage(img)}>
              <div style={{ width: 48, height: 48, borderRadius: 6, overflow: 'hidden', flexShrink: 0, background: 'var(--bg-3)' }}>
                <img src={img.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              </div>
              <div className="orch-row-main">
                <div className="orch-row-title" style={{ fontSize: 13 }}>{img.prompt.slice(0, 60)}{img.prompt.length > 60 ? '...' : ''}</div>
                <div className="orch-row-sub">{img.params.width}x{img.params.height} * Steps: {img.params.steps} * CFG: {img.params.cfgScale}{img.seed != null && ' * Seed: ' + img.seed}</div>
                {getTags(img.id).length > 0 && (
                  <div style={{ display: 'flex', gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
                    {getTags(img.id).map((tag: string) => (<span key={tag} className="orch-chip" style={{ fontSize: 10 }}>{tag}</span>))}
                  </div>
                )}
              </div>
              <div className="orch-row-meta" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>{new Date(img.timestamp).toLocaleDateString()}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Detail Sidebar */}
      {selectedHistoryImage && (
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
              {selectedHistoryImage.seed != null && ' * Seed: ' + selectedHistoryImage.seed}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button className="orch-btn xs" onClick={() => toggleStar(selectedHistoryImage.id)}><Star size={12} fill={isStarred(selectedHistoryImage.id) ? 'currentColor' : 'none'} /></button>
              <button className="orch-btn xs" onClick={() => downloadImage(selectedHistoryImage.url, 'image-' + selectedHistoryImage.id.slice(0, 8) + '.png')}><Download size={12} />Download</button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)' }}>Tags</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {getTags(selectedHistoryImage.id).map((tag: string) => (
                  <span key={tag} className="orch-chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    {tag}
                    <button className="orch-icon-btn" style={{ width: 16, height: 16 }} onClick={() => handleTagRemove(tag)}><X size={10} /></button>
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
      )}
    </div>
  );
}