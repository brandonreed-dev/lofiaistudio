import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';

interface EditorToolbarProps {
  name: string;
  enabled: boolean;
  /** True when the canvas differs from the saved workflow. */
  dirty: boolean;
  saving: boolean;
  onRename: (name: string) => void;
  onToggleEnabled: (enabled: boolean) => void;
  onSave: () => void;
}

/**
 * The editor's sub-bar from the mock: the workflow name, the unsaved marker, the
 * Active switch and Save.
 *
 * The name is a draft until blur or Enter, so a half-typed name is never written
 * to the server; Escape abandons the edit. The draft re-syncs when the stored
 * name changes (a save, or opening another workflow).
 */
export function EditorToolbar({ name, enabled, dirty, saving, onRename, onToggleEnabled, onSave }: EditorToolbarProps) {
  const [draft, setDraft] = useState(name);

  useEffect(() => {
    setDraft(name);
  }, [name]);

  const commit = () => {
    const trimmed = draft.trim();
    if (!trimmed) {
      setDraft(name);
      return;
    }
    if (trimmed !== name) onRename(trimmed);
  };

  return (
    <div className="flex flex-wrap items-center gap-2.5 border-b border-[var(--border-c)] bg-[var(--bg-1)] px-5 py-2">
      <Input
        aria-label="Workflow name"
        className="w-[220px] border-transparent bg-transparent text-[15px] font-bold hover:border-[var(--border-c)] focus-visible:border-[var(--border-c)]"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            setDraft(name);
            event.currentTarget.blur();
          }
        }}
      />
      <span aria-live="polite" className="text-xs text-[var(--text-3)]">
        {dirty ? '● Unsaved' : saving ? 'Saving…' : ''}
      </span>
      <span className="flex-1" />
      <span className="text-xs text-[var(--text-2)]">Active</span>
      <Switch checked={enabled} onChange={onToggleEnabled} label="Workflow active" />
      <button
        type="button"
        onClick={onSave}
        disabled={saving}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Save size={14} />
        {saving ? 'Saving…' : 'Save'}
      </button>
    </div>
  );
}
