import { useEffect, useRef, useState } from 'react';
import { FileText, Plus, Settings2, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import type { PromptDraft } from './PromptSaveDialog';
import { suggestedPromptName } from './promptMenuHelpers';

export interface PromptMenuEntry extends PromptDraft {
  id: string;
}

interface PromptMenuProps {
  /** The panel's saved prompt templates, in display order. */
  prompts: readonly PromptMenuEntry[];
  /** The composer's current prompt/text, saved verbatim as a new prompt. */
  value: string;
  /** The composer's current negative prompt, saved only when non-empty. */
  negativeValue?: string;
  /** Whether "Save current" captures `negativeValue` too. */
  withNegative?: boolean;
  /** Fills the composer from a chosen prompt and closes the menu. */
  onUse: (entry: PromptMenuEntry) => void;
  /** Persists the current composer text under a name. */
  onSave: (draft: PromptDraft) => void;
  onDelete: (id: string) => void;
  /** Optional jump to the panel's Prompts tab. */
  onManage?: () => void;
  disabled?: boolean;
  /** Panel-specific trigger styling (chips vs ghost buttons). */
  triggerClassName?: string;
  /** Which side of the trigger the popup opens on. Defaults to above. */
  placement?: 'top' | 'bottom';
  /** Which edge of the trigger the popup aligns to. Defaults to left. */
  align?: 'left' | 'right';
  /** The save-current action label. Defaults to "Save current prompt". */
  saveLabel?: string;
}

const DEFAULT_TRIGGER =
  'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] disabled:cursor-not-allowed disabled:opacity-50';
const GHOST_ACTION =
  'inline-flex h-7 w-full cursor-pointer items-center gap-1.5 rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] disabled:cursor-not-allowed disabled:opacity-50';
const PLACEMENT = {
  top: 'bottom-full mb-1.5',
  bottom: 'top-full mt-1.5',
};
const ALIGN = {
  left: 'left-0',
  right: 'right-0',
};

/**
 * The small prompt-library menu shared by the generation panels.
 *
 * It deliberately does one thing per row: choose a saved prompt to fill the
 * composer, save the composer's current text under a name (including the
 * negative prompt when the panel has one), or delete a prompt. The panel owns
 * the store and supplies the callbacks; this component owns only the popup state
 * and its Escape/outside-click handling.
 */
export function PromptMenu({
  prompts,
  value,
  negativeValue,
  withNegative = false,
  onUse,
  onSave,
  onDelete,
  onManage,
  disabled,
  triggerClassName = DEFAULT_TRIGGER,
  placement = 'top',
  align = 'left',
  saveLabel = 'Save current prompt',
}: PromptMenuProps) {
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const wrapperRef = useRef<HTMLDivElement>(null);

  const close = () => {
    setOpen(false);
    setNaming(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Topmost layer first: the naming form sits above the prompt list.
      if (naming) setNaming(false);
      else setOpen(false);
    };
    const onPointerDown = (event: MouseEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [open, naming]);

  const choose = (entry: PromptMenuEntry) => {
    onUse(entry);
    close();
  };

  const startNaming = () => {
    setName(suggestedPromptName(value));
    setNaming(true);
  };

  const save = () => {
    const prompt = value.trim();
    const trimmedName = name.trim();
    if (!trimmedName || !prompt) return;
    onSave({
      name: trimmedName,
      prompt,
      ...(withNegative && negativeValue?.trim() ? { negativePrompt: negativeValue.trim() } : {}),
    });
    close();
  };

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        className={triggerClassName}
        onClick={() => (open ? close() : setOpen(true))}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Choose a saved prompt or save the current prompt"
      >
        <FileText size={12} />
        Prompts
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Prompts"
          className={`absolute z-30 flex max-h-[320px] w-[min(320px,calc(100vw-32px))] flex-col overflow-y-auto rounded-lg border border-[var(--border-c)] bg-[var(--bg-1)] p-1 shadow-[var(--shadow-lg)] ${PLACEMENT[placement]} ${ALIGN[align]}`}
        >
          <div className="px-2 py-1.5 text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--text-3)]">
            Saved prompts
          </div>
          {prompts.length === 0 ? (
            <p className="px-2 pb-2 pt-1 text-[12px] text-[var(--text-3)]">No saved prompts yet.</p>
          ) : (
            prompts.map((prompt) => (
              <div key={prompt.id} className="flex items-center gap-1 rounded-md hover:bg-[var(--bg-2)]">
                <button
                  type="button"
                  className="min-w-0 flex-1 cursor-pointer rounded-md px-2 py-1.5 text-left"
                  onClick={() => choose(prompt)}
                >
                  <span className="block truncate text-[13px] font-semibold text-[var(--text-0)]">{prompt.name}</span>
                  <span className="block truncate text-[11px] text-[var(--text-3)]">{prompt.prompt}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(prompt.id)}
                  aria-label={`Delete prompt ${prompt.name}`}
                  title="Delete this prompt"
                  className="mr-1 grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-md text-[var(--text-3)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--red)]"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))
          )}

          <div className="my-1 border-t border-[var(--border-c)]" />

          {naming ? (
            <div className="flex flex-col gap-1.5 p-1.5">
              <Input
                aria-label="Prompt name"
                placeholder="Prompt name…"
                value={name}
                autoFocus
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') save();
                }}
              />
              <p className="px-0.5 text-[11px] text-[var(--text-3)]">
                {withNegative && negativeValue?.trim()
                  ? 'Saves the current prompt and negative prompt.'
                  : 'Saves the current prompt text.'}
              </p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  className="inline-flex h-7 cursor-pointer items-center rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                  onClick={save}
                  disabled={!name.trim() || !value.trim()}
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
          ) : (
            <button
              type="button"
              className={GHOST_ACTION}
              onClick={startNaming}
              disabled={!value.trim()}
              title={value.trim() ? 'Save the current prompt' : 'Type a prompt first'}
            >
              <Plus size={12} />
              {saveLabel}
            </button>
          )}

          {onManage && (
            <button
              type="button"
              className={`${GHOST_ACTION} text-[var(--accent)]`}
              onClick={() => {
                close();
                onManage();
              }}
            >
              <Settings2 size={12} />
              Manage prompts
            </button>
          )}
        </div>
      )}
    </div>
  );
}
