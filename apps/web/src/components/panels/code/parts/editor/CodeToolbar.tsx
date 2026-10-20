import { Braces, Minus, Plus, Save, Search, Shuffle, Workflow } from 'lucide-react';
import { useCodeStore, MAX_FONT_SIZE, MIN_FONT_SIZE } from '@/stores/codeStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { formatJson, minifyJson } from '../../codeEditorHelpers';
import { isImportableWorkflowJson } from '@/lib/services/workflowImport';

interface CodeToolbarProps {
  onFind: () => void;
  /** Save the active buffer — the same path Ctrl/Cmd+S takes. */
  onSave: () => void;
  /** Send the buffer to the Workflows panel as an import. */
  onImportToWorkflows: (name: string, text: string) => void;
}

/**
 * The editor toolbar.
 *
 * Format, Minify, Changes and the font steppers only appear when they can do
 * something: the JSON tools need a buffer that parses (and the toast says why when it
 * does not), the font steppers stop at the ends of the range, and Save is disabled
 * while the buffer is clean. The Find button opens CodeMirror's own search panel —
 * which already does find, replace, regex and whole-word — rather than a second
 * implementation of the same thing.
 */
export function CodeToolbar({ onFind, onSave, onImportToWorkflows }: CodeToolbarProps) {
  const buffer = useCodeStore((s) => s.buffers.find((b) => b.id === s.activeBufferId) ?? null);
  const showDiff = useCodeStore((s) => s.showDiff);
  const setShowDiff = useCodeStore((s) => s.setShowDiff);
  const fontSize = useCodeStore((s) => s.fontSize);
  const setFontSize = useCodeStore((s) => s.setFontSize);
  const updateBuffer = useCodeStore((s) => s.updateBuffer);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  if (!buffer) return null;
  const isJson = buffer.category === 'json';

  const applyJson = (next: string | null, what: string) => {
    if (next === null) {
      pushToast(`Can’t ${what} — fix the JSON problem first`);
      return;
    }
    updateBuffer(buffer.id, next);
    pushToast(`${what === 'format' ? 'Formatted' : 'Minified'} ${buffer.name}`);
  };

  const button =
    'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold text-[var(--text-0)] transition-colors disabled:cursor-not-allowed disabled:opacity-50';
  const iconButton =
    'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-0)] transition-colors disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[var(--border)] bg-[var(--bg-1)] px-3 py-1.5">
      {isJson && (
        <>
          <button type="button" className={button} onClick={() => applyJson(formatJson(buffer.content), 'format')}>
            <Braces size={12} />
            Format
          </button>
          <button type="button" className={button} onClick={() => applyJson(minifyJson(buffer.content), 'minify')}>
            Minify
          </button>
        </>
      )}
      <button type="button" className={button} onClick={onFind} title="Find and replace — Ctrl+F">
        <Search size={12} />
        Find
      </button>
      <button
        type="button"
        className={button}
        aria-pressed={showDiff}
        onClick={() => setShowDiff(!showDiff)}
        title="Diff against the last saved version"
      >
        <Shuffle size={12} />
        Changes
      </button>
      <button
        type="button"
        className={iconButton}
        onClick={() => setFontSize(fontSize - 1)}
        disabled={fontSize <= MIN_FONT_SIZE}
        title="Smaller text"
        aria-label="Smaller text"
      >
        <Minus size={12} />
      </button>
      <button
        type="button"
        className={iconButton}
        onClick={() => setFontSize(fontSize + 1)}
        disabled={fontSize >= MAX_FONT_SIZE}
        title="Larger text"
        aria-label="Larger text"
      >
        <Plus size={12} />
      </button>
      {isImportableWorkflowJson(buffer.content) && (
        <button
          type="button"
          className={button}
          onClick={() => onImportToWorkflows(buffer.name, buffer.content)}
          title="Import this JSON as a workflow"
        >
          <Workflow size={12} />
          Import to Workflows
        </button>
      )}
      <span className="flex-1" />
      <button
        type="button"
        className={`${button} border-[var(--accent)] bg-[var(--accent)] text-white hover:bg-[#8c6cff]`}
        onClick={onSave}
        disabled={!buffer.modified}
        title="Save — Ctrl+S"
      >
        <Save size={12} />
        Save
      </button>
    </div>
  );
}
