import { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { EmptyState } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { PromptSaveDialog, type PromptDraft } from './PromptSaveDialog';

export interface PromptEntry {
  id: string;
  name: string;
  prompt: string;
  negativePrompt?: string;
  createdAt?: string;
}

/**
 * The Prompts tab shared by Image, Audio, Video and 3D.
 *
 * It is a library, not a second generator: Use writes the saved prompt (and optional negative)
 * into the panel's existing composer and returns to the generator; Delete removes the stored
 * template. The panel owns the store, so this component stays presentational and testable.
 */
export function PromptLibraryTab({
  prompts,
  description,
  emptyHint,
  withNegative = false,
  onUse,
  onDelete,
  onAdd,
}: {
  prompts: PromptEntry[];
  description: string;
  emptyHint: string;
  withNegative?: boolean;
  onUse: (entry: PromptEntry) => void;
  onDelete: (id: string) => void;
  onAdd: (draft: PromptDraft) => void;
}) {
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return prompts;
    return prompts.filter(
      (entry) =>
        entry.name.toLowerCase().includes(query) ||
        entry.prompt.toLowerCase().includes(query) ||
        (entry.negativePrompt ?? '').toLowerCase().includes(query),
    );
  }, [prompts, search]);

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto max-w-[620px] text-[12px] text-[var(--text-2)]">{description}</p>
        <Input
          className="h-8 w-52"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search prompts…"
          aria-label="Search prompts"
        />
        <button
          type="button"
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
          onClick={() => setShowAdd(true)}
        >
          <Plus size={14} /> Prompt
        </button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title={prompts.length === 0 ? 'No saved prompts' : 'No prompts match this search'}
          subtitle={prompts.length === 0 ? emptyHint : 'Clear the search to see every prompt.'}
        />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3.5">
          {filtered.map((entry) => (
            <div
              key={entry.id}
              className="flex flex-col rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4"
            >
              <div className="flex items-start gap-2">
                <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-[var(--text-0)]">
                  {entry.name}
                </span>
                <button
                  type="button"
                  aria-label={`Delete prompt ${entry.name}`}
                  title="Delete this prompt"
                  onClick={() => onDelete(entry.id)}
                  className="cursor-pointer text-[var(--text-2)] transition-colors hover:text-[var(--red)]"
                >
                  <Trash2 size={13} />
                </button>
              </div>
              <p className="mt-1.5 line-clamp-4 whitespace-pre-wrap text-[12px] text-[var(--text-2)]">{entry.prompt}</p>
              {entry.negativePrompt && (
                <p className="mt-2 line-clamp-2 text-[11px] text-[var(--text-3)]">Negative: {entry.negativePrompt}</p>
              )}
              <button
                type="button"
                onClick={() => onUse(entry)}
                className="mt-3 inline-flex h-7 cursor-pointer items-center justify-center rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#8c6cff]"
              >
                Use prompt
              </button>
            </div>
          ))}
        </div>
      )}

      {showAdd && (
        <PromptSaveDialog open withNegative={withNegative} onSave={onAdd} onClose={() => setShowAdd(false)} />
      )}
    </div>
  );
}
