import { useState } from 'react';
import { Plus, X } from 'lucide-react';

/**
 * Tags replace the old emoji reaction bar on a chat message.
 *
 * A tag is a reusable label rather than a one-tap mood, so it can be searched in the
 * Tags tab and survives as text. The control stays compact: existing tags are pills,
 * and the `+` opens a one-line input. Enter adds, Escape cancels; clicking a pill's
 * × removes it.
 */
export function MessageTags({
  tags = [],
  onAdd,
  onRemove,
}: {
  tags?: string[];
  onAdd?: (tag: string) => void;
  onRemove?: (tag: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [value, setValue] = useState('');

  if (!onAdd && !onRemove && tags.length === 0) return null;

  const commit = () => {
    const tag = value.trim().replace(/^#+/, '').trim();
    if (tag) onAdd?.(tag);
    setValue('');
    setAdding(false);
  };

  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {tags.map((tag) => (
        <span
          key={tag}
          className="inline-flex items-center gap-0.5 rounded-full border border-[var(--border-c)] bg-[var(--bg-2)] py-px pl-1.5 pr-0.5 text-[11px] leading-4 text-[var(--text-1)]"
        >
          <span>#{tag}</span>
          {onRemove && (
            <button
              type="button"
              aria-label={`Remove tag ${tag}`}
              title={`Remove tag ${tag}`}
              onClick={() => onRemove(tag)}
              className="grid h-4 w-4 cursor-pointer place-items-center rounded-full text-[var(--text-3)] hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
            >
              <X size={9} />
            </button>
          )}
        </span>
      ))}

      {onAdd &&
        (adding ? (
          <input
            autoFocus
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commit();
              } else if (event.key === 'Escape') {
                setValue('');
                setAdding(false);
              }
            }}
            aria-label="Tag this message"
            placeholder="tag"
            className="h-5 w-24 rounded-full border border-[var(--accent)] bg-transparent px-2 text-[11px] outline-none"
          />
        ) : (
          <button
            type="button"
            aria-label="Add tag"
            title="Add a tag"
            onClick={() => setAdding(true)}
            className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border border-[var(--border-c)] text-[var(--text-3)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            <Plus size={11} />
          </button>
        ))}
    </div>
  );
}
