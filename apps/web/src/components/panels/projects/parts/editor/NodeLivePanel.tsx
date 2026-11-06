import { useEffect, useMemo, useState } from 'react';
import { Loader2, Play, RefreshCw, ScrollText, Square } from 'lucide-react';
import type { ProjectNode, RuntimeLogLine } from '@lofiaistudio/shared';
import { useRuntimeLogs, useRuntimeProcessAction, useRuntimeSupervisor } from '@/lib/queries/runtimes';
import { nodeActionAvailability, serviceStatus } from '../../projectServiceActions';

/**
 * The node's process, and the three things Studio may actually do to it.
 *
 * Every control is gated on a fact rather than drawn optimistically:
 *
 * - a node that names no service gets **no buttons**, and a sentence saying how to give it one;
 * - with `LOFIAISTUDIO_SUPERVISOR` off, Start/Stop/Restart are hidden — the endpoints exist and the flag is
 *   what makes them refuse, so offering them would be offering a 503;
 * - Start appears only when the process is not running, Restart/Stop only when it is.
 *
 * The log tail is a **cursor poll**, not a stream: nothing pushes service output to the browser, so the panel
 * asks for what is new every two seconds while it is open and stops when it closes. The cursor is the
 * server's `nextSince`, so lines are appended rather than re-read — and the buffer is the server's, so the
 * panel cannot grow one of its own.
 */
export function NodeLivePanel({ node }: { node: ProjectNode }) {
  const supervisor = useRuntimeSupervisor();
  const rules = useMemo(() => nodeActionAvailability(node, supervisor.data), [node, supervisor.data]);
  const { service } = rules;
  const status = serviceStatus(supervisor.data, service);

  const start = useRuntimeProcessAction('start');
  const stop = useRuntimeProcessAction('stop');
  const restart = useRuntimeProcessAction('restart');

  const [logsOpen, setLogsOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [tick, setTick] = useState(0);
  const [lines, setLines] = useState<RuntimeLogLine[]>([]);

  // A different node means a different service: the buffer belongs to the one that was open.
  useEffect(() => {
    setLines([]);
    setCursor(0);
    setTick(0);
    setLogsOpen(false);
  }, [service]);

  const page = useRuntimeLogs(service, cursor, { enabled: logsOpen, tick });

  useEffect(() => {
    if (!page.data) return;
    const fresh = page.data.lines ?? [];
    if (fresh.length > 0) {
      setLines((previous) => [...previous, ...fresh].slice(-200));
      setCursor(page.data.nextSince);
    }
  }, [page.data]);

  // While the tail is open the panel asks again every two seconds. `tick` is part of the query key, so each
  // poll is its own small request from the current cursor rather than a re-read of the whole buffer.
  useEffect(() => {
    if (!logsOpen || !service) return;
    const timer = setInterval(() => setTick((value) => value + 1), 2_000);
    return () => clearInterval(timer);
  }, [logsOpen, service]);

  const busy = start.isPending || stop.isPending || restart.isPending;

  return (
    <div className="flex flex-col gap-2" data-testid="node-live-panel">
      <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
        <span className="rounded bg-[var(--bg-3)] px-1.5 py-0.5 font-mono text-[var(--text-1)]">
          {service ?? 'no service'}
        </span>
        {status && <span className="text-[var(--text-2)]">{status.state}</span>}
        {status?.pid ? <span className="text-[var(--text-3)]">pid {status.pid}</span> : null}
        {status && status.restarts > 0 ? (
          <span className="text-[var(--amber)]">
            {status.restarts} restart{status.restarts === 1 ? '' : 's'}
          </span>
        ) : null}
      </div>

      {rules.reason ? (
        <p className="text-[11.5px] text-[var(--text-2)]">{rules.reason}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <ActionButton
            label="Start"
            icon={<Play size={12} />}
            disabled={!rules.canStart || busy}
            onClick={() => service && start.mutate(service)}
          />
          <ActionButton
            label="Restart"
            icon={<RefreshCw size={12} />}
            disabled={!rules.canRestart || busy}
            onClick={() => service && restart.mutate(service)}
          />
          <ActionButton
            label="Stop"
            icon={<Square size={12} />}
            disabled={!rules.canStop || busy}
            onClick={() => service && stop.mutate(service)}
          />
          <span className="flex-1" />
          <ActionButton
            label={logsOpen ? 'Hide logs' : 'Logs'}
            icon={<ScrollText size={12} />}
            onClick={() => setLogsOpen((open) => !open)}
            active={logsOpen}
          />
        </div>
      )}

      {logsOpen && (
        <div
          className="max-h-[180px] min-h-[64px] overflow-y-auto rounded-md bg-[var(--bg-0)] p-2 font-mono text-[10.5px] leading-relaxed text-[var(--text-2)]"
          data-testid="node-log-tail"
        >
          {page.isLoading && lines.length === 0 ? (
            <span className="inline-flex items-center gap-1.5 text-[var(--text-3)]">
              <Loader2 size={11} className="spin" /> reading…
            </span>
          ) : lines.length === 0 ? (
            // Honest empty state: a process that has logged nothing yet, or one that is not running at all.
            <span className="text-[var(--text-3)]">Nothing captured yet.</span>
          ) : (
            lines.map((line) => (
              <div key={line.seq} className={line.level === 'error' ? 'text-[var(--red)]' : undefined}>
                <span className="text-[var(--text-3)]">{new Date(line.at).toLocaleTimeString()} </span>
                {line.text}
              </div>
            ))
          )}
        </div>
      )}

      {start.error instanceof Error ? <p className="text-[11px] text-[var(--red)]">{start.error.message}</p> : null}
      {stop.error instanceof Error ? <p className="text-[11px] text-[var(--red)]">{stop.error.message}</p> : null}
      {restart.error instanceof Error ? <p className="text-[11px] text-[var(--red)]">{restart.error.message}</p> : null}
    </div>
  );
}

function ActionButton({
  label,
  icon,
  disabled,
  onClick,
  active,
}: {
  label: string;
  icon: React.ReactNode;
  disabled?: boolean;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={`inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-1.5 text-[11.5px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        active
          ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]'
          : 'border-[var(--border-c)] bg-[var(--bg-1)] text-[var(--text-1)] hover:bg-[var(--bg-3)]'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}
