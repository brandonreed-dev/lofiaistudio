import { useState } from 'react';
import { Download, RotateCcw, Save, Star, Tag as TagIcon, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { useImageStore, type GeneratedImage } from '@/stores/imageStore';
import type { ImageActions } from '../../hooks/useImageActions';
import { formatSize } from '../../imageParamsHelpers';

const ACTION =
  'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const PRIMARY =
  'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff]';

/**
 * The lightbox's details pane: the prompt, the real generation metadata, the
 * star and tag editor, and every action the mock offers.
 *
 * It replaced the History tab's inline detail card, so the same controls are
 * reachable from the generator's tiles and the history grid alike. The metadata
 * is what the image actually recorded — an image opened from Storage has no
 * params and says `default size` rather than inventing a resolution.
 */
export function ImageDetails({
  image,
  actions,
  onDelete,
}: {
  image: GeneratedImage;
  actions: ImageActions;
  onDelete: () => void;
}) {
  const isStarred = useImageStore((s) => s.isStarred);
  const toggleStar = useImageStore((s) => s.toggleStar);
  const getTags = useImageStore((s) => s.getTags);
  const addTag = useImageStore((s) => s.addTag);
  const removeTag = useImageStore((s) => s.removeTag);
  const [tagInput, setTagInput] = useState('');
  const tags = getTags(image.id);
  const starred = isStarred(image.id);

  const handleTagAdd = () => {
    if (!tagInput.trim()) return;
    addTag(image.id, tagInput.trim());
    setTagInput('');
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-[var(--text-1)]">{image.prompt || 'No prompt recorded'}</p>

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12.5px]">
        <dt className="text-[var(--text-2)]">Model</dt>
        <dd className="text-right text-[var(--text-1)]">{image.modelId}</dd>
        <dt className="text-[var(--text-2)]">Size</dt>
        <dd className="text-right text-[var(--text-1)]">{formatSize(image.params)}</dd>
        <dt className="text-[var(--text-2)]">Steps</dt>
        <dd className="text-right text-[var(--text-1)]">{image.params.steps ?? '—'}</dd>
        <dt className="text-[var(--text-2)]">Guidance</dt>
        <dd className="text-right text-[var(--text-1)]">{image.params.cfgScale ?? '—'}</dd>
        <dt className="text-[var(--text-2)]">Seed</dt>
        <dd className="text-right text-[var(--text-1)]">{image.seed ?? 'random'}</dd>
        <dt className="text-[var(--text-2)]">Mode</dt>
        <dd className="text-right text-[var(--text-1)]">
          {image.usedReference === undefined ? '—' : image.usedReference ? 'image-to-image' : 'text-to-image'}
        </dd>
      </dl>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-pressed={starred}
          className={`${ACTION} ${starred ? 'border-[var(--accent)] text-[var(--accent)]' : ''}`}
          onClick={() => toggleStar(image.id)}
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
                  onClick={() => removeTag(image.id, tag)}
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
        <button type="button" className={PRIMARY} onClick={() => actions.reuseSettings(image)}>
          <RotateCcw size={13} />
          Reuse settings
        </button>
        <button type="button" className={ACTION} onClick={() => actions.makeVariation(image)}>
          Make variation
        </button>
        <button type="button" className={ACTION} onClick={() => actions.useAsReference(image)}>
          Use as reference
        </button>
        <button type="button" className={ACTION} onClick={() => actions.download(image)}>
          <Download size={13} />
          Download
        </button>
        <button
          type="button"
          className={ACTION}
          disabled={actions.savingToStorage || !actions.canSaveToStorage}
          title={
            actions.canSaveToStorage
              ? 'Copy this image into a Storage source'
              : 'No storage source is configured — add one in Storage first'
          }
          onClick={() => actions.saveToStorage(image)}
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
