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
          ? {
              text: r.data.text,
              duration: r.data.duration,
              language: r.data.language,
              audioFileName: r.data.audioFileName,
            }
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
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          <FileAudio size={14} />
          Audio History
        </div>
        <div className="flex items-center gap-1.5">
          {history.some((r) => isStarred(r.data.id)) && (
            <button
              className={
                showStarsOnly
                  ? 'inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors'
                  : 'inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]'
              }
              onClick={() => setShowStarsOnly(!showStarsOnly)}
            >
              <Star size={12} />
              Starred
            </button>
          )}
          {history.length > 0 && (
            <>
              <button
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                onClick={handleBatchDownload}
              >
                <Download size={12} />
                Batch
              </button>
              <button
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                onClick={handleExportMetadata}
              >
                <Download size={12} />
              </button>
              <button
                className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                onClick={handleClearHistory}
              >
                <Trash2 size={12} />
                Clear All
              </button>
            </>
          )}
        </div>
      </div>
      {history.length > 0 && (
        <div className="flex gap-2 border-b border-[var(--border-c)] px-3.5 py-2">
          <div className="relative flex-1">
            <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--text-2)]" />
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] py-2 pl-7 pr-2.5 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              placeholder="Search by text, model, or tag..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-1">
            <ArrowUpDown size={12} className="text-[var(--text-2)]" />
            <select
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as AudioSortOption)}
            >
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
