import { AlertTriangle, CheckCircle2, Info, Wrench } from 'lucide-react';
import type { RefObject } from 'react';
import { useCodeStore } from '@/stores/codeStore';
import type { CodeEditorHandle } from '../../CodeEditor';
import { useCodeAssistant } from '../../hooks/useCodeAssistant';
import { useCodeDiagnostics } from '../../hooks/useCodeDiagnostics';

/**
 * The bottom panel.
 *
 * JSON only, and it says so: there is no language server in this build, so a `.ts` file
 * gets "no checker for this language" rather than a tick that means nothing. When a
 * problem *is* found, the row jumps to it, and the fix button appears only when the
 * repair is one the panel can make deterministically (a trailing comma) — otherwise it
 * hands the question to the assistant.
 *
 * The design's **Output** tab is absent along with `▶ Run`: nothing in this build can
 * execute a workspace file without a sandbox, so there is nothing honest to put there.
 */
export function CodeProblemsPanel({ editorRef }: { editorRef: RefObject<CodeEditorHandle> }) {
  const open = useCodeStore((s) => s.problemsOpen);
  const setOpen = useCodeStore((s) => s.setProblemsOpen);
  const setRightPanel = useCodeStore((s) => s.setRightPanel);
  const buffer = useCodeStore((s) => s.buffers.find((b) => b.id === s.activeBufferId) ?? null);
  const updateBuffer = useCodeStore((s) => s.updateBuffer);
  const { problems, checkable, repair } = useCodeDiagnostics();
  const { ask } = useCodeAssistant();

  if (!open) return null;

  const askAssistant = () => {
    setRightPanel('assistant');
    void ask('Fix problems', 'fix');
  };

  return (
    <div className="flex max-h-[180px] shrink-0 flex-col border-t border-[var(--border)] bg-[var(--bg-1)]">
      <div className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-1.5 text-[12px] font-semibold">
        <AlertTriangle size={13} className="text-[var(--text-2)]" />
        Problems
        <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-px text-[11px] text-[var(--text-2)]">
          {problems.length}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[var(--text-3)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          onClick={() => setOpen(false)}
          aria-label="Close problems"
        >
          ×
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-3 py-2 text-[12.5px]">
        {!buffer && <div className="text-[var(--text-3)]">Open a file to check it.</div>}

        {buffer && !checkable && (
          <div className="flex items-center gap-2 text-[var(--text-3)]">
            <Info size={13} />
            No checker for {buffer.category} files — Problems reads JSON buffers only.
          </div>
        )}

        {buffer && checkable && problems.length === 0 && (
          <div className="flex items-center gap-2 text-[var(--green)]">
            <CheckCircle2 size={13} />
            {buffer.name} parses.
          </div>
        )}

        {problems.map((problem) => (
          <div key={`${problem.line}-${problem.column}`} className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="cursor-pointer text-left text-[var(--red)] underline-offset-2 hover:underline"
              onClick={() => editorRef.current?.goToLine(problem.line)}
            >
              ✕ {problem.message} — line {problem.line}, col {problem.column}
            </button>
            {repair !== null && (
              <button
                type="button"
                className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-[11px] font-semibold text-[var(--text-0)]"
                onClick={() => buffer && updateBuffer(buffer.id, repair)}
              >
                <Wrench size={11} />
                Remove trailing comma
              </button>
            )}
            <button
              type="button"
              className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-[11px] font-semibold text-[var(--text-0)]"
              onClick={askAssistant}
            >
              Ask the assistant
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
