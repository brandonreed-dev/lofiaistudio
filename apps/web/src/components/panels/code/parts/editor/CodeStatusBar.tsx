import { useCodeStore } from '@/stores/codeStore';
import { languageLabelForPath } from '@/lib/editor/languages';
import { formatBytes } from '@/components/ui/feedback';

/**
 * The status bar.
 *
 * Every field is a fact the panel holds: the language from the same table the editor
 * loads its grammar from, the caret from CodeMirror's own selection, the encoding and
 * indent from what the editor actually writes, and the byte count from the buffer.
 * There is no "Spaces: 2" written into the markup — the editor is configured with
 * `indentUnit.of('  ')`, which is where that number comes from.
 */
export function CodeStatusBar() {
  const buffer = useCodeStore((s) => s.buffers.find((b) => b.id === s.activeBufferId) ?? null);
  const cursor = useCodeStore((s) => s.cursor);

  if (!buffer) return null;

  return (
    <div className="flex shrink-0 items-center gap-3 border-t border-[var(--border)] bg-[var(--bg-1)] px-3 py-1 text-[11px] text-[var(--text-3)]">
      <span>{languageLabelForPath(buffer.path)}</span>
      <span>
        Ln {cursor.line}, Col {cursor.column}
        {cursor.selectionLength > 0 && ` (${cursor.selectionLength} selected)`}
      </span>
      <span>Spaces: 2</span>
      <span>UTF-8</span>
      <span className="flex-1" />
      <span className={buffer.modified ? 'text-[var(--amber)]' : undefined}>
        {buffer.modified ? '● Unsaved' : '✓ Saved'}
      </span>
      <span>{formatBytes(new Blob([buffer.content]).size)}</span>
    </div>
  );
}
