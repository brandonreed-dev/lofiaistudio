import { useEffect, useState } from 'react';
import { FileText, FolderOpen, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { useAudioStore } from '@/stores/audioStore';

const GHOST =
  'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] disabled:cursor-not-allowed disabled:opacity-50';

/**
 * Saved text snippets for the text-to-speech box.
 *
 * These are deliberately **not** the Templates tab's saved settings: a snippet is
 * a reusable piece of text, which is why the label says "Snippets" — the two used
 * to share the word "Templates" while meaning different things.
 *
 * The menu owns its open state, its naming form and its Escape handling: nothing
 * outside it needs any of them (`docs/panel-refactor-pattern.md`,
 * "Hotkey/Escape ownership").
 */
export function SnippetMenu() {
  const snippets = useAudioStore((s) => s.promptTemplates);
  const text = useAudioStore((s) => s.text);
  const setText = useAudioStore((s) => s.setText);
  const addPromptTemplate = useAudioStore((s) => s.addPromptTemplate);
  const deletePromptTemplate = useAudioStore((s) => s.deletePromptTemplate);
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');

  useEffect(() => {
    if (!open && !naming) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Topmost overlay first: the naming form sits above the dropdown.
      if (naming) setNaming(false);
      else setOpen(false);
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open, naming]);

  const save = () => {
    if (!name.trim() || !text.trim()) return;
    addPromptTemplate(name.trim(), text);
    setName('');
    setNaming(false);
  };

  return (
    <div className="relative flex items-center gap-1">
      {snippets.length > 0 && (
        <div className="relative">
          <button
            type="button"
            aria-expanded={open}
            className={GHOST}
            onClick={() => setOpen((value) => !value)}
            title="Insert a saved snippet"
          >
            <FolderOpen size={12} />
            Snippets
          </button>
          {open && (
            <div className="absolute right-0 top-full z-10 min-w-[200px] rounded-lg border border-[var(--border-c)] bg-[var(--bg-1)] p-1 shadow-[0_4px_12px_rgba(0,0,0,0.2)]">
              {snippets.map((snippet) => (
                <div key={snippet.id} className="flex items-center gap-3 rounded px-2 py-1.5 text-[13px]">
                  <button
                    type="button"
                    className="flex flex-1 cursor-pointer items-center text-left"
                    onClick={() => {
                      setText(snippet.text);
                      setOpen(false);
                    }}
                  >
                    <span className="flex-1">{snippet.name}</span>
                  </button>
                  <button
                    type="button"
                    className="grid h-5 w-5 cursor-pointer place-items-center rounded-md text-[var(--text-3)] transition-colors hover:bg-[var(--bg-3)]"
                    onClick={() => deletePromptTemplate(snippet.id)}
                    aria-label={`Delete snippet ${snippet.name}`}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        className={GHOST}
        disabled={!text.trim()}
        onClick={() => setNaming((value) => !value)}
        title="Save the current text as a snippet"
      >
        <FileText size={12} />
        Save snippet
      </button>

      {naming && (
        <div className="absolute right-4 z-10 mt-2 flex w-[280px] flex-col gap-2 rounded-lg border border-[var(--border-c)] bg-[var(--bg-1)] p-2.5 shadow-[0_4px_12px_rgba(0,0,0,0.2)]">
          <Input
            aria-label="Snippet name"
            placeholder="Snippet name…"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') save();
            }}
          />
          <div className="flex gap-1.5">
            <button
              type="button"
              className="inline-flex h-7 cursor-pointer items-center rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-xs font-semibold text-white"
              onClick={save}
              disabled={!name.trim()}
            >
              Save
            </button>
            <button
              type="button"
              className="inline-flex h-7 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold text-[var(--text-0)]"
              onClick={() => setNaming(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
