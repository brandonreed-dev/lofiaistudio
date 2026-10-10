import { useState } from 'react';
import { Download, RotateCcw, X, Tag as TagIcon } from 'lucide-react';
import { useVideoStore, type GeneratedVideo } from '@/stores/videoStore';
import { downloadVideo } from '../../hooks/useVideoDownloads';
import { StarButton } from '../shared/StarButton';

/** Detail sidebar for the selected history result. Owns the tag input state. */
export function ResultDetail({ onLoadVideoConfig }: { onLoadVideoConfig: (video: GeneratedVideo) => void }) {
  const selectedResult = useVideoStore((s) => s.selectedResult);
  const setSelectedResult = useVideoStore((s) => s.setSelectedResult);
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
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors h-fit">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">Details</div>
        <button
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={() => setSelectedResult(null)}
        >
          <X size={14} />
        </button>
      </div>
      <div className="flex flex-col gap-3 p-4">
        <video src={data.url} controls className="w-full rounded-lg" />
        <div className="text-xs text-[var(--text-2)]">{data.prompt}</div>
        <div className="flex gap-1.5">
          <StarButton
            id={data.id}
            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
          />
          <button
            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
            onClick={() => onLoadVideoConfig(data)}
          >
            <RotateCcw size={12} />
            Reuse
          </button>
          <button
            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
            onClick={() => downloadVideo(data.url, `video-${data.id.slice(0, 8)}.mp4`)}
          >
            <Download size={12} />
            Download
          </button>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold">Tags</span>
          <div className="flex flex-wrap gap-1">
            {getTags(data.id).map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-1)]"
              >
                {tag}
                <button
                  className="relative flex h-4 w-4 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors"
                  onClick={() => removeTag(data.id, tag)}
                >
                  <X size={10} />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-1">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors flex-1"
              placeholder="Add tag..."
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
            />
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
              onClick={handleTagAdd}
            >
              <TagIcon size={12} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
