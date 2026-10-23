import { X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { formatDuration } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { JobRun } from '../types';
import { JobStatusPill } from './shared/JobBadges';

/**
 * One run, in detail.
 *
 * What it shows is what the run recorded, and it says so where that is less than a reader
 * might expect:
 *
 *  - **Node output, not a timed trace.** A workflow run stores `output` keyed by node id, but
 *    it has one total duration — no per-step timings exist, so none are drawn.
 *  - **No steps at all for an agent run.** An agent run records its duration, tokens and round
 *    count; the tool loop's rounds are the only step signal in the build, and a single-shot run
 *    has none.
 *  - **Retry only while the job exists.** A run outlives the job that made it, and there is
 *    nothing left to re-run.
 */
export function JobRunDrawer({
  run,
  onClose,
  onRetry,
}: {
  run: JobRun;
  onClose: () => void;
  onRetry: (jobId: string) => void;
}) {
  const navigate = useNavigate();
  const entries = run.output ? Object.entries(run.output) : [];

  const copyId = () => {
    void navigator.clipboard.writeText(run.id).catch(() => undefined);
  };

  return (
    <aside
      aria-label={`Run details for ${run.target}`}
      className="fixed inset-y-0 right-0 z-[80] flex w-[460px] max-w-full flex-col border-l border-[var(--border-c)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]"
    >
      <header className="flex items-center gap-2 border-b border-[var(--border-c)] px-4 py-3">
        <JobStatusPill status={run.status} />
        <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{run.target}</span>
        <button
          type="button"
          aria-label="Close run details"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </header>

      <div className="flex-1 overflow-auto p-4">
        {run.error ? (
          <p className="mb-3 rounded-[10px] border border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] px-3 py-2 text-[13px] text-[var(--red)]">
            <span className="font-semibold">Failed:</span> {run.error}
          </p>
        ) : null}

        <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[13px]">
          <dt className="text-[var(--text-2)]">Run ID</dt>
          <dd className="break-all">{run.id}</dd>
          <dt className="text-[var(--text-2)]">Job</dt>
          <dd className="break-words">{run.jobName}</dd>
          <dt className="text-[var(--text-2)]">Triggered by</dt>
          <dd>{run.trigger}</dd>
          <dt className="text-[var(--text-2)]">Started</dt>
          <dd>{new Date(run.startedAt).toLocaleString()}</dd>
          <dt className="text-[var(--text-2)]">Duration</dt>
          <dd>{run.durationMs === null ? 'not reported' : formatDuration(run.durationMs)}</dd>
        </dl>

        <h3 className="mb-1.5 mt-5 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-2)]">Output</h3>
        {entries.length === 0 ? (
          <p className="text-xs text-[var(--text-2)]">
            {run.kind === 'agent'
              ? 'An agent run records its duration, tokens and round count — no per-step output.'
              : 'This run recorded no node output.'}
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {entries.map(([nodeId, value]) => (
              <li key={nodeId} className="rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-1.5">
                <code className="font-mono text-[11px] text-[var(--text-2)]">{nodeId}</code>
                <pre className="mt-1 max-h-[200px] overflow-auto whitespace-pre-wrap break-all text-[11.5px] leading-relaxed text-[var(--text-1)]">
                  {JSON.stringify(value, null, 2)}
                </pre>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-[11px] text-[var(--text-3)]">
          Output is recorded per node, not as a timed trace — the run has one total duration.
        </p>
      </div>

      <footer className="flex flex-wrap gap-2 border-t border-[var(--border-c)] px-4 py-3">
        {run.status === 'failed' && run.jobId ? (
          <button
            type="button"
            className={cn(
              'cursor-pointer rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 py-1.5 text-[13px] font-semibold text-white',
              'transition-colors hover:bg-[#8c6cff]',
            )}
            onClick={() => onRetry(run.jobId as string)}
          >
            ↻ Retry
          </button>
        ) : null}
        <button
          type="button"
          className="cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-1.5 text-[13px] font-medium transition-colors hover:bg-[var(--bg-3)]"
          onClick={copyId}
        >
          Copy run ID
        </button>
        <button
          type="button"
          className="cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-1.5 text-[13px] font-medium transition-colors hover:bg-[var(--bg-3)]"
          onClick={() => void navigate(run.kind === 'agent' ? '/agents' : '/workflows')}
        >
          Open in {run.kind === 'agent' ? 'Agents' : 'Workflows'}
        </button>
      </footer>
    </aside>
  );
}
