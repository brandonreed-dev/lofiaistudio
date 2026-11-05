import { FileSearch, ListTree, Sparkles } from 'lucide-react';
import { Select } from '@/components/ui/input';
import { useCodeStore } from '@/stores/codeStore';
import { ProjectScopeSelect } from '../../shared/ProjectScopeSelect';
import { useProjectScope } from '../../shared/useProjectScope';
import { useProblemCount } from '../hooks/useCodeDiagnostics';

interface CodeHeaderProps {
  onQuickOpen: () => void;
}

/**
 * The panel's top bar: the title, the workspace it is browsing, and the three toggles the design puts
 * there.
 *
 * **Two controls, and they do different jobs.** The project scope is the Studio-wide filter every
 * panel shares; the workspace select lists the roots that scope allows (`storage:<id>` for the Studio
 * output directories, `repo:<projectId>` for this checkout). Choosing a project narrows the workspace
 * list, and choosing a workspace switches the tree — the path beside the title is the real root the
 * server returned, so the two can never disagree.
 *
 * The Problems button carries a live count — the mock's `· 1` is the same idea, computed from the
 * buffer instead of written into the markup.
 */
export function CodeHeader({ onQuickOpen }: CodeHeaderProps) {
  const root = useCodeStore((s) => s.root);
  const workspaces = useCodeStore((s) => s.workspaces);
  const workspaceId = useCodeStore((s) => s.workspaceId);
  const setWorkspace = useCodeStore((s) => s.setWorkspace);
  const { isVisible } = useProjectScope();
  const scopedWorkspaces = workspaces.filter((workspace) => isVisible(workspace));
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
      <ProjectScopeSelect id="code-scope" />
      {scopedWorkspaces.length > 0 && (
        <>
          <label className="sr-only" htmlFor="code-workspace">
            Workspace
          </label>
          <Select
            id="code-workspace"
            className="h-8 w-auto cursor-pointer py-0 text-[12.5px]"
            value={scopedWorkspaces.some((workspace) => workspace.id === workspaceId) ? workspaceId : ''}
            onChange={(event) => setWorkspace(event.target.value)}
            title="Which root the explorer browses"
          >
            {scopedWorkspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.label}
                {workspace.kind === 'repo' ? ' (repository)' : ''}
              </option>
            ))}
          </Select>
        </>
      )}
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
