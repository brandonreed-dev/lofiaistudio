import { useState } from 'react';
import { Download, Film, RotateCcw, Save, Star, Tag as TagIcon, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { useVideoStore, type GeneratedVideo } from '@/stores/videoStore';
import type { VideoActions } from '../../hooks/useVideoActions';
import { clipDuration, formatClipDuration, formatVideoSize } from '../../videoParamsHelpers';

const ACTION =
  'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const PRIMARY =
  'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff]';

/**
 * The lightbox's details pane: the prompt, the real generation metadata, the
 * star and tag editor, and every action the mock offers.
 *
 * It replaced the History tab's inline detail card, so the same controls are
 * reachable from the generator's grid and the history grid alike. The metadata is
 * what the clip actually recorded — the seed is the one that was *requested* (the
 * video endpoint returns no seed, unlike the image one) and an entry opened from
 * Storage says `default size` rather than inventing a resolution.
 */
export function VideoDetails({
  video,
  actions,
  onDelete,
}: {
  video: GeneratedVideo;
  actions: VideoActions;
  onDelete: () => void;
}) {
  const isStarred = useVideoStore((s) => s.isStarred);
  const toggleStar = useVideoStore((s) => s.toggleStar);
  const getTags = useVideoStore((s) => s.getTags);
  const addTag = useVideoStore((s) => s.addTag);
  const removeTag = useVideoStore((s) => s.removeTag);
  const [tagInput, setTagInput] = useState('');
  const tags = getTags(video.id);
  const starred = isStarred(video.id);
  const seconds = video.duration || clipDuration(video.frames, video.params.fps);

  const handleTagAdd = () => {
    if (!tagInput.trim()) return;
    addTag(video.id, tagInput.trim());
    setTagInput('');
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-[var(--text-1)]">{video.prompt || 'No prompt recorded'}</p>

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12.5px]">
        <dt className="text-[var(--text-2)]">Model</dt>
        <dd className="text-right text-[var(--text-1)]">{video.modelId}</dd>
        <dt className="text-[var(--text-2)]">Size</dt>
        <dd className="text-right text-[var(--text-1)]">{formatVideoSize(video.params)}</dd>
        <dt className="text-[var(--text-2)]">Length</dt>
        <dd className="text-right text-[var(--text-1)]">
          {formatClipDuration(seconds)}
          {video.frames ? ` · ${video.frames}f @ ${video.params.fps ?? '—'} fps` : ''}
        </dd>
        <dt className="text-[var(--text-2)]">Steps</dt>
        <dd className="text-right text-[var(--text-1)]">{video.params.steps ?? '—'}</dd>
        <dt className="text-[var(--text-2)]">Guidance</dt>
        <dd className="text-right text-[var(--text-1)]">{video.params.cfgScale ?? '—'}</dd>
        <dt className="text-[var(--text-2)]">Seed</dt>
        <dd className="text-right text-[var(--text-1)]">{video.params.seed ?? 'random'}</dd>
        <dt className="text-[var(--text-2)]">Mode</dt>
        <dd className="text-right text-[var(--text-1)]">
          {video.usedReference === undefined ? '—' : video.usedReference ? 'image-to-video' : 'text-to-video'}
        </dd>
      </dl>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-pressed={starred}
          className={`${ACTION} ${starred ? 'border-[var(--accent)] text-[var(--accent)]' : ''}`}
          onClick={() => toggleStar(video.id)}
        >
          <Star size={12} fill={starred ? 'currentColor' : 'none'} />
          {starred ? 'Starred' : 'Star'}
        </button>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-[var(--text-1)]">Tags</span>
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-1)]"
              >
                {tag}
                <button
                  type="button"
                  className="cursor-pointer text-[var(--text-2)] hover:text-[var(--text-0)]"
                  aria-label={`Remove tag ${tag}`}
                  onClick={() => removeTag(video.id, tag)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex gap-1">
          <Input
            className="flex-1"
            placeholder="Add tag…"
            aria-label="Add a tag"
            value={tagInput}
            onChange={(event) => setTagInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') handleTagAdd();
            }}
          />
          <button type="button" className={ACTION} onClick={handleTagAdd} aria-label="Add tag">
            <TagIcon size={12} />
          </button>
        </div>
      </div>

      <div className="grid gap-1.5">
        <button type="button" className={PRIMARY} onClick={() => actions.reuseSettings(video)}>
          <RotateCcw size={13} />
          Reuse settings
        </button>
        <button
          type="button"
          className={ACTION}
          disabled={actions.extractingFrame}
          title="Reads the clip's final frame and uses it as the next run's start frame"
          onClick={() => actions.continueFromLastFrame(video)}
        >
          <Film size={13} />
          {actions.extractingFrame ? 'Reading last frame…' : 'Continue from last frame'}
        </button>
        <button type="button" className={ACTION} onClick={() => actions.makeVariation(video)}>
          Make variation
        </button>
        <button type="button" className={ACTION} onClick={() => actions.download(video)}>
          <Download size={13} />
          Download
        </button>
        <button
          type="button"
          className={ACTION}
          disabled={actions.savingToStorage || !actions.canSaveToStorage}
          title={
            actions.canSaveToStorage
              ? 'Copy this clip into a Storage source'
              : 'No storage source is configured — add one in Storage first'
          }
          onClick={() => actions.saveToStorage(video)}
        >
          <Save size={13} />
          {actions.savingToStorage ? 'Saving…' : 'Save to Storage'}
        </button>
        <button type="button" className={`${ACTION} text-[var(--red)]`} onClick={onDelete}>
          <Trash2 size={13} />
          Delete
        </button>
      </div>
    </div>
  );
}
