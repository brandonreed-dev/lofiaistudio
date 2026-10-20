import { FileSearch, ListTree, Sparkles } from 'lucide-react';
import { useCodeStore } from '@/stores/codeStore';
import { useProblemCount } from '../hooks/useCodeDiagnostics';

interface CodeHeaderProps {
  onQuickOpen: () => void;
}

/**
 * The panel's top bar: the title, the workspace path, and the three toggles the design
 * puts there.
 *
 * The path is the real workspace root (`GET /api/code/root`, carried on the tree
 * response), and the Problems button carries a live count — the mock's `· 1` is the
 * same idea, computed from the buffer instead of written into the markup.
 */
export function CodeHeader({ onQuickOpen }: CodeHeaderProps) {
  const root = useCodeStore((s) => s.root);
  const rightPanel = useCodeStore((s) => s.rightPanel);
  const setRightPanel = useCodeStore((s) => s.setRightPanel);
  const problemsOpen = useCodeStore((s) => s.problemsOpen);
  const setProblemsOpen = useCodeStore((s) => s.setProblemsOpen);
  const problemCount = useProblemCount();

  const toggleClass = (active: boolean) =>
    `inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-3 text-[13px] font-semibold transition-colors ${
      active
        ? 'border-[var(--accent)] bg-[var(--accent)] text-white hover:bg-[#8c6cff]'
        : 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-0)]'
    }`;

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <h1 className="text-[22px] font-bold tracking-[-0.015em]">Code</h1>
      {root && (
        <span
          className="truncate rounded-md bg-[var(--bg-3)] px-2 py-1 font-mono text-xs text-[var(--text-2)]"
          title={root}
        >
          {root}
        </span>
      )}
      <span className="flex-1" />
      <button type="button" className={toggleClass(false)} onClick={onQuickOpen} title="Go to file — Ctrl+P">
        <FileSearch size={14} />
        Quick open
      </button>
      <button
        type="button"
        className={toggleClass(problemsOpen)}
        aria-pressed={problemsOpen}
        onClick={() => setProblemsOpen(!problemsOpen)}
      >
        <ListTree size={14} />
        Problems{problemCount > 0 ? ` · ${problemCount}` : ''}
      </button>
      <button
        type="button"
        className={toggleClass(rightPanel === 'assistant')}
        aria-pressed={rightPanel === 'assistant'}
        onClick={() => setRightPanel(rightPanel === 'assistant' ? null : 'assistant')}
      >
        <Sparkles size={14} />
        Assistant
      </button>
    </div>
  );
}
