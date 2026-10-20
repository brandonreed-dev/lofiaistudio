import type { RefObject } from 'react';
import { useCodeStore } from '@/stores/codeStore';
import { outlineFor } from '../../codeEditorHelpers';
import type { CodeEditorHandle } from '../../CodeEditor';

/**
 * The Outline tab: what the active buffer declares, in order.
 *
 * Derived from the text per language (`outlineFor`), so it works on an unsaved buffer
 * with a syntax error in it — which is exactly when an outline earns its place. A
 * language with no rule says so rather than showing invented entries.
 */
export function CodeOutlinePanel({ editorRef }: { editorRef: RefObject<CodeEditorHandle> }) {
  const buffer = useCodeStore((s) => s.buffers.find((b) => b.id === s.activeBufferId) ?? null);
  const entries = buffer ? outlineFor(buffer.path, buffer.content) : [];

  if (!buffer) return <div className="px-3.5 py-3 text-xs text-[var(--text-3)]">Open a file to outline it.</div>;

  if (entries.length === 0) {
    return (
      <div className="px-3.5 py-3 text-xs text-[var(--text-3)]">
        Nothing to outline in {buffer.name} — either it declares nothing, or this language has no outline rule yet.
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto py-2">
      {entries.map((entry) => (
        <button
          key={`${entry.line}-${entry.label}`}
          type="button"
          className="flex w-full cursor-pointer items-center gap-2 px-3.5 py-1 text-left text-[13px] transition-colors hover:bg-[var(--bg-2)]"
          style={{ paddingLeft: 14 + entry.depth * 14 }}
          onClick={() => editorRef.current?.goToLine(entry.line)}
        >
          <span className="min-w-0 flex-1 truncate">{entry.label}</span>
          <span className="shrink-0 text-[11px] text-[var(--text-3)]">
            {entry.detail}
            {entry.detail ? ' · ' : ''}L{entry.line}
          </span>
        </button>
      ))}
    </div>
  );
}
