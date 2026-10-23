import { Play, RotateCw, ScrollText, Settings2, Square, Zap } from 'lucide-react';
import { relativeTime } from '@/components/ui/feedback';
import { cn } from '@/lib/utils';
import { startBlockedReason } from '../../serverEditorHelpers';
import { formatLatency } from '../../serversHelpers';
import { ModalityChips, ProcessStateChip, ServerStatusChip, ServiceAvatar } from '../shared/ServerBadges';
import { btnGhost, btnPrimary, btnSecondary, card } from '../shared/buttons';
import type { ServerTestResult } from '../../hooks/useServerActions';
import type { ServerLightboxTab, ServerRow } from '../../types';

/**
 * One service.
 *
 * Actions are narrowed by `capabilities`, so a control that cannot act is never drawn: a
 * built-in has no process (no Start/Stop), a service with no endpoint gets no Test, and Logs
 * exists only where a supervisor could capture output. Start says *why* it is unavailable in
 * its tooltip rather than sitting inert, and the name — not the card — is the button that
 * opens the lightbox, so no control nests inside another.
 */
export function ServerCard({
  row,
  busy,
  testResult,
  supervisionEnabled,
  onOpen,
  onStart,
  onStop,
  onRestart,
  onTest,
}: {
  row: ServerRow;
  busy: boolean;
  testResult: ServerTestResult | undefined;
  supervisionEnabled: boolean;
  onOpen: (tab: ServerLightboxTab) => void;
  onStart: () => void;
  onStop: () => void;
  onRestart: () => void;
  onTest: () => void;
}) {
  const process = row.process?.state ?? 'stopped';
  const running = process === 'running' || process === 'starting' || process === 'restarting';
  const blocked = startBlockedReason(row.service, row.process?.command ?? '', supervisionEnabled);
  const models = row.models.length === 0 ? '—' : `${row.loadedCount} of ${row.models.length} loaded`;

  return (
    <div
      // A named group, so a screen reader announces the service a control belongs to — and
      // so a test can scope a query to one card instead of guessing at a class name.
      role="group"
      aria-label={row.label}
      className={cn(card, 'flex flex-col gap-3 p-4')}
    >
      <div className="flex items-start gap-3">
        <ServiceAvatar service={row.service} />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onOpen('overview')}
            className="block max-w-full cursor-pointer truncate text-left text-[14.5px] font-semibold hover:text-[var(--accent)]"
          >
            {row.label}
          </button>
          <div className="truncate text-[11.5px] text-[var(--text-2)]">
            {row.endpoint || (row.capabilities.configurable ? 'No endpoint configured' : 'Built in to the Studio')}
            {row.version ? ` · v${row.version}` : ''}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <ServerStatusChip status={row.status} />
          {row.capabilities.supervised && <ProcessStateChip state={process} />}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <ModalityChips modalities={row.modalities} />
        <span className="rounded-full border border-[var(--border-c)] px-2.5 py-0.5 text-[11.5px] text-[var(--text-3)]">
          {row.kind === 'built-in' ? 'built-in' : 'external'}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 border-y border-[var(--border-c)] py-2">
        <div>
          <div className="text-[13px] font-semibold">{models}</div>
          <div className="text-[11px] text-[var(--text-3)]">models</div>
        </div>
        <div>
          <div className="text-[13px] font-semibold">{formatLatency(row.avgLatencyMs)}</div>
          <div className="text-[11px] text-[var(--text-3)]">avg latency</div>
        </div>
        <div>
          <div className="text-[13px] font-semibold">{row.requests}</div>
          <div className="text-[11px] text-[var(--text-3)]">requests · 7d</div>
        </div>
      </div>

      {testResult ? (
        <div className={cn('text-[11.5px]', testResult.ok ? 'text-[var(--green)]' : 'text-[var(--red)]')}>
          {testResult.ok ? '✓' : '✕'} {testResult.message}
        </div>
      ) : row.lastEvent ? (
        <div className="text-[11.5px] text-[var(--text-2)]">
          Last: {row.lastEvent.type} · {relativeTime(row.lastEvent.at)}
          {row.lastEvent.detail ? ` — ${row.lastEvent.detail}` : ''}
        </div>
      ) : (
        <div className="text-[11.5px] text-[var(--text-3)]">No transitions recorded yet</div>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-1.5">
        {row.capabilities.supervised && !running && (
          <button
            type="button"
            className={btnPrimary}
            onClick={onStart}
            disabled={busy || blocked !== undefined}
            title={blocked}
          >
            <Play size={13} /> Start
          </button>
        )}
        {row.capabilities.supervised && running && (
          <>
            <button type="button" className={btnSecondary} onClick={onStop} disabled={busy}>
              <Square size={13} /> Stop
            </button>
            <button type="button" className={btnSecondary} onClick={onRestart} disabled={busy}>
              <RotateCw size={13} /> Restart
            </button>
          </>
        )}
        {row.capabilities.probeable && row.endpoint.trim() !== '' && (
          <button type="button" className={btnSecondary} onClick={onTest} disabled={busy}>
            <Zap size={13} /> Test
          </button>
        )}
        {row.capabilities.supervised && (
          <button type="button" className={btnSecondary} onClick={() => onOpen('logs')} disabled={busy}>
            <ScrollText size={13} /> Logs
          </button>
        )}
        <span className="flex-1" />
        <button
          type="button"
          className={btnGhost}
          onClick={() => onOpen('configure')}
          disabled={!row.capabilities.configurable}
          title={row.capabilities.configurable ? undefined : 'This runtime has no fields to configure here.'}
        >
          <Settings2 size={13} /> Configure
        </button>
      </div>
    </div>
  );
}
