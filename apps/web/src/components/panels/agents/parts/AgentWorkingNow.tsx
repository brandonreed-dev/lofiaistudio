import { useEffect, useState } from 'react';
import { Square } from 'lucide-react';
import type { WorkingAgent } from '../types';
import { elapsedSeconds, runTriggerLabel } from '../agentHelpers';

/**
 * The agents working right now.
 *
 * A row is a `running` run — written when the work started, closed when it ended — so
 * this list is a fact rather than a stored flag. Progress is the tool loop's real round
 * count where the run reports one, and absent otherwise: a single-shot run has no steps
 * to count, so no percentage is invented for it.
 */
export function AgentWorkingNow({ working, onStop }: { working: WorkingAgent[]; onStop: (runId: string) => void }) {
  return (
    <section className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4">
      <div className="mb-3 flex items-center gap-2">
        <strong className="text-[13.5px]">Working now</strong>
        <span className="ml-auto text-[12px] text-[var(--text-3)]">
          {working.length > 0 ? `${working.length} running` : 'idle'}
        </span>
      </div>

      {working.length === 0 ? (
        <p className="py-6 text-center text-[12.5px] text-[var(--text-2)]">
          Nothing running. Press <strong>Run</strong> on an agent to start a task.
        </p>
      ) : (
        <div className="flex flex-col">
          {working.map((run) => (
            <WorkingRow key={run.runId} run={run} onStop={() => onStop(run.runId)} />
          ))}
        </div>
      )}
    </section>
  );
}

/** One in-flight run, with a clock that ticks while it is open. */
function WorkingRow({ run, onStop }: { run: WorkingAgent; onStop: () => void }) {
  const [now, setNow] = useState(() => Date.now());

  // A one-second clock is the honest equivalent of the mock's progress bar: it shows
  // time passing, which is the only thing we can actually observe.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const seconds = elapsedSeconds(run.startedAt, now);

  return (
    <div className="flex items-center gap-3 border-t border-[var(--border-c)] py-2.5 first:border-t-0 first:pt-0">
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <strong className="truncate text-[13px]">{run.name}</strong>
          <span className="ml-auto shrink-0 text-[11.5px] text-[var(--text-3)] tabular-nums">
            {Math.floor(seconds / 60)}m {String(seconds % 60).padStart(2, '0')}s
            {run.rounds !== undefined ? ` · round ${run.rounds}` : ''}
          </span>
        </div>
        <div className="truncate text-[12px] text-[var(--text-2)]">{run.label}</div>
        <div className="text-[11px] text-[var(--text-3)]">
          {run.modelId} · from {runTriggerLabel(run.trigger)}
          {run.rounds === undefined ? ' · no step count for this run' : ''}
        </div>
      </div>
      <button
        type="button"
        onClick={onStop}
        className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)] [&>svg]:h-3 [&>svg]:w-3"
      >
        <Square />
        Stop
      </button>
    </div>
  );
}
