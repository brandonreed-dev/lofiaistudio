import type { RefObject } from 'react';
import { FileText } from 'lucide-react';
import { useCodeStore } from '@/stores/codeStore';
import { useIsDark } from '@/lib/editor/useIsDark';
import { CodeEditor, type CodeEditorHandle } from '../../CodeEditor';
import type { CodeViewMode } from '../../types';
import { CodeDiffView } from './CodeDiffView';
import { CodePreview } from './CodePreview';

/**
 * The editor area: the buffer, a diff against its saved copy, or a media preview.
 *
 * Which one is *derived*, never stored — a non-textual buffer can only be previewed, and
 * a textual one shows the diff while `showDiff` is on. That is why switching to an image
 * and back cannot leave the panel showing a diff of a file that has no text.
 */
export function CodeSurface({ editorRef }: { editorRef: RefObject<CodeEditorHandle> }) {
  const buffer = useCodeStore((s) => s.buffers.find((b) => b.id === s.activeBufferId) ?? null);
  const showDiff = useCodeStore((s) => s.showDiff);
  const fontSize = useCodeStore((s) => s.fontSize);
  const updateBuffer = useCodeStore((s) => s.updateBuffer);
  const setCursor = useCodeStore((s) => s.setCursor);
  const isDark = useIsDark();

  if (!buffer) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 bg-[var(--bg-1)] text-center text-[var(--text-2)]">
        <FileText size={30} className="text-[var(--text-3)]" />
        <div className="text-[13px]">No file open</div>
        <div className="text-[11px]">
          Pick one from the explorer, or press{' '}
          <kbd className="rounded border border-[var(--border-c)] px-1">Ctrl+P</kbd>
        </div>
      </div>
    );
  }

  const textual = buffer.category === 'text' || buffer.category === 'json';
  const view: CodeViewMode = !textual ? 'preview' : showDiff ? 'diff' : 'editor';

  if (view === 'preview') return <CodePreview />;
  if (view === 'diff') return <CodeDiffView />;

  return (
    <div className="min-h-0 flex-1 overflow-hidden bg-[var(--bg-1)]">
      <CodeEditor
        ref={editorRef}
        bufferKey={buffer.id}
        value={buffer.content}
        path={buffer.path}
        isDark={isDark}
        fontSize={fontSize}
        onChange={(next) => updateBuffer(buffer.id, next)}
        onCursor={(line, column, selectionLength) => setCursor({ line, column, selectionLength })}
        onSave={() => void useCodeStore.getState().saveBuffer(buffer.id)}
      />
    </div>
  );
}
