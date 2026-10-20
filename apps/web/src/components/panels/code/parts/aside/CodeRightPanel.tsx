import { Braces, List, Sparkles } from 'lucide-react';
import type { RefObject } from 'react';
import { useCodeStore } from '@/stores/codeStore';
import type { CodeEditorHandle } from '../../CodeEditor';
import type { CodeRightTab } from '../../types';
import { CodeAssistantPanel } from './CodeAssistantPanel';
import { CodeOutlinePanel } from './CodeOutlinePanel';
import { CodeTreePanel } from './CodeTreePanel';

const TABS: { id: CodeRightTab; label: string; icon: typeof List }[] = [
  { id: 'assistant', label: 'Assistant', icon: Sparkles },
  { id: 'outline', label: 'Outline', icon: List },
  { id: 'tree', label: 'Tree', icon: Braces },
];

/**
 * The right-hand column: Assistant, Outline, Tree.
 *
 * The tab is store state, so the header's Assistant button can collapse the column and
 * the panel reopens where it was left (persisted, like the Calendar's view). It is not a
 * modal: all three tabs read the file that is already open, so nothing is being
 * "dismissed" by switching to another panel.
 */
export function CodeRightPanel({
  editorRef,
  onOpenParams,
}: {
  editorRef: RefObject<CodeEditorHandle>;
  onOpenParams: () => void;
}) {
  const rightPanel = useCodeStore((s) => s.rightPanel);
  const setRightPanel = useCodeStore((s) => s.setRightPanel);

  if (rightPanel === null) return null;

  return (
    <aside
      aria-label="Assistant, outline and tree"
      className="flex min-h-0 w-[340px] shrink-0 flex-col rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]"
    >
      <div className="flex shrink-0 items-center gap-0.5 border-b border-[var(--border)] px-2">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={rightPanel === tab.id}
            className={`flex cursor-pointer items-center gap-1.5 border-b-2 px-2.5 py-2 text-[12.5px] font-medium transition-colors ${
              rightPanel === tab.id
                ? 'border-[var(--accent)] text-[var(--text-0)]'
                : 'border-transparent text-[var(--text-2)] hover:text-[var(--text-0)]'
            }`}
            onClick={() => setRightPanel(tab.id)}
          >
            <tab.icon size={12} />
            {tab.label}
          </button>
        ))}
        <span className="flex-1" />
      </div>

      {rightPanel === 'assistant' && <CodeAssistantPanel onOpenParams={onOpenParams} />}
      {rightPanel === 'outline' && <CodeOutlinePanel editorRef={editorRef} />}
      {rightPanel === 'tree' && <CodeTreePanel />}
    </aside>
  );
}
