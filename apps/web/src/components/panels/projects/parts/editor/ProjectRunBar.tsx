import { useState } from 'react';
import { GitBranch, Loader2, Play } from 'lucide-react';
import type { Project, ProjectStatusReport } from '@lofiaistudio/shared';
import { runProjectStack, type StackRunResult } from '@/lib/queries/projects';
import type { ProjectNodeEnvironment } from '../../projectCatalog';
import type { EditorEnvFilter } from '../../types';

interface ProjectRunBarProps {
  project: Project;
  /** The live reading, or `undefined` while the first one is in flight. */
  status: ProjectStatusReport | undefined;
  /** The environment the toolbar's filter is on — carried here so Run starts what is being looked at. */
  environment: EditorEnvFilter;
}

/**
 * What a project can *do*, stated as narrowly as it can be kept.
 *
 * Three facts and one control:
 *
 * - the **checkout** — branch, dirty, ahead/behind — read from git, or explicitly "no checkout to read";
 * - the **coverage** of the reading — how many nodes something measures, and how many are `declared`. That
 *   number is the point: a canvas of eleven boxes where two are measured should say "2 of 11", not paint
 *   eleven dots;
 * - **Run stack**, which starts only the services the chosen environment's nodes declare (`config.service`)
 *   and shows exactly what was started and what was skipped. When nothing is startable the server refuses
 *   with its reason, and that reason is what this bar prints.
 *
 * Deliberately not here: deployment execution, `.env` injection, an embedded terminal and `git pull`. Each is
 * a control this build cannot keep, and the sprint records them as refused rather than drawing them.
 */
export function ProjectRunBar({ project, status, environment }: ProjectRunBarProps) {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<StackRunResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const target: ProjectNodeEnvironment | null = environment === 'all' ? null : environment;
  const measured = status?.nodes.filter((node) => node.measured).length ?? 0;
  const total = status?.nodes.length ?? project.nodes.length;
  const declared = status?.nodes.filter((node) => node.state === 'declared').length ?? 0;
  const git = status?.git;

  const run = async () => {
    if (!target) return;
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      setResult(await runProjectStack(project.id, target));
    } catch (err) {
      // The refusal is the useful part — "nothing here names a runtime" tells the user what to fix.
      setError(err instanceof Error ? err.message : 'The stack could not be started.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div
      className="flex flex-wrap items-center gap-2.5 border-b border-[var(--border-c)] bg-[var(--bg-2)] px-5 py-2 text-xs text-[var(--text-2)]"
      data-testid="project-run-bar"
    >
      {git ? (
        <span className="inline-flex items-center gap-1.5">
          <GitBranch size={13} className="shrink-0 text-[var(--text-3)]" />
          <span className="font-mono text-[var(--text-1)]">{git.branch}</span>
          {git.dirty ? (
            <span className="rounded bg-[rgba(245,158,11,0.16)] px-1.5 py-px text-[11px] font-semibold text-[var(--amber)]">
              {git.changedFiles} changed
            </span>
          ) : (
            <span className="text-[var(--text-3)]">clean</span>
          )}
          {git.ahead || git.behind ? (
            <span className="text-[var(--text-3)]">
              {git.ahead ?? 0} ahead, {git.behind ?? 0} behind
            </span>
          ) : null}
        </span>
      ) : (
        <span className="text-[var(--text-3)]">No checkout to read</span>
      )}

      <span aria-hidden className="text-[var(--text-3)]">
        ·
      </span>

      <span data-testid="project-run-bar-coverage">
        <strong className="font-semibold text-[var(--text-0)]">{measured}</strong> of {total} nodes measured
        {declared > 0 ? ` · ${declared} declared` : ''}
      </span>

      <span className="flex-1" />

      {result && (
        <span className="text-[var(--green)]" data-testid="project-run-bar-result">
          Started {result.started.map((entry) => entry.service).join(', ') || 'nothing'}
          {result.skipped.length > 0
            ? ` · ${result.skipped.length} node${result.skipped.length === 1 ? '' : 's'} skipped`
            : ''}
        </span>
      )}
      {error && (
        <span className="max-w-[520px] text-[var(--red)]" data-testid="project-run-bar-error">
          {error}
        </span>
      )}

      <button
        type="button"
        onClick={() => void run()}
        disabled={running || !target}
        title={
          target
            ? `Start the services the ${target} environment declares`
            : 'Pick an environment in the toolbar filter to run its stack'
        }
        className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] disabled:cursor-not-allowed disabled:opacity-55"
      >
        {running ? <Loader2 size={13} className="spin" /> : <Play size={13} />}
        Run stack
      </button>
    </div>
  );
}
