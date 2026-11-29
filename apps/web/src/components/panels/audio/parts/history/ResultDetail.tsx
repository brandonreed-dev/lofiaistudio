import { useState } from 'react';
import { Mic, Volume2, X, Download, Trash2, Tag as TagIcon } from 'lucide-react';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaProps } from '@/lib/studioUrl';
import { useAudioStore } from '@/stores/audioStore';
import { downloadAudio } from '../../hooks/useAudioDownloads';
import { StarButton } from '../shared/StarButton';
import { CopyButton } from '../shared/CopyButton';
import { Input } from '@/components/ui/input';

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
  const origin = getStudioOrigin();

  const handleTagAdd = () => {
    if (tagInput.trim()) {
      addTag(data.id, tagInput.trim());
      setTagInput('');
    }
  };

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors h-fit">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          {isTranscription ? <Mic size={14} /> : <Volume2 size={14} />}Details
        </div>
        <button
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={() => setSelectedResult(null)}
        >
          <X size={14} />
        </button>
      </div>
      <div className="flex flex-col gap-3 p-4">
        <p className="text-[13px] leading-[1.5]">{data.text}</p>
        {audioUrl && <audio {...studioMediaProps(origin, audioUrl)} controls className="h-10 w-full" />}
        <div className="text-xs text-[var(--text-2)]">
          {selectedResult.type === 'transcription' ? (
            <>
              Duration: {selectedResult.data.duration.toFixed(1)}s · File: {selectedResult.data.audioFileName}
              {selectedResult.data.language && <> · Language: {selectedResult.data.language}</>}
            </>
          ) : (
            <>
              Duration: {selectedResult.data.duration.toFixed(1)}s · Voice: {selectedResult.data.voice}
            </>
          )}
        </div>
        <div className="flex gap-1.5">
          <StarButton
            id={data.id}
            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
          />
          <CopyButton text={data.text} id={data.id} variant="button" />
          {audioUrl && (
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
              onClick={() => downloadAudio(audioUrl, `speech-${data.id.slice(0, 8)}.wav`)}
            >
              <Download size={12} />
              Download
            </button>
          )}
          <button
            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--red)] transition-colors"
            onClick={() => {
              removeFromHistory(data.id);
              setSelectedResult(null);
            }}
          >
            <Trash2 size={12} />
            Delete
          </button>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-[var(--text-1)]">Tags</span>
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
            <Input
              className="flex-1"
              placeholder="Add tag..."
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
            />
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
              onClick={handleTagAdd}
              aria-label="Add tag"
            >
              <TagIcon size={12} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
