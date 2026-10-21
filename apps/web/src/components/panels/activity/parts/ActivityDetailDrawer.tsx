import { useEffect, useRef } from 'react';
import { ArrowDown, ArrowUp, Copy, ExternalLink, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ACTIVITY_STATUS_META } from '../activityCatalog';
import { eventOutcome, formatActivityTime, formatCost, formatDuration } from '../activityHelpers';
import type { ActivityEntityTarget, ActivityEventLike } from '../types';
import { ActivityStatusPill, ActivityTypeChip } from './shared/ActivityBadges';

/**
 * The event details drawer.
 *
 * It shows only fields the recorded event carries. There is deliberately no
 * trace breakdown (no spans are stored), no prompt/response (never persisted)
 * and no Replay (no endpoint) — each is replaced by the raw event or by nothing.
 */
export function ActivityDetailDrawer({
  event,
  target,
  projectName,
  hasPrevious,
  hasNext,
  onClose,
  onPrevious,
  onNext,
  onCopy,
  onOpenEntity,
  onCreateTask,
}: {
  event: ActivityEventLike;
  target: ActivityEntityTarget | null;
  projectName?: string;
  hasPrevious: boolean;
  hasNext: boolean;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onCopy: () => void;
  onOpenEntity: (target: ActivityEntityTarget) => void;
  onCreateTask: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    restoreRef.current = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => restoreRef.current?.focus();
  }, []);

  const outcome = eventOutcome(event);
  const status = ACTIVITY_STATUS_META[outcome];

  return (
    <aside
      className="fixed inset-y-0 right-0 z-40 flex w-[480px] max-w-full flex-col border-l border-[var(--border-c)] bg-[var(--bg-1)] shadow-[-10px_0_30px_rgba(0,0,0,0.25)]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="activity-detail-title"
    >
      <div className="flex items-center gap-2 border-b border-[var(--border-c)] px-4 py-3">
        <ActivityTypeChip type={event.type} />
        <ActivityStatusPill outcome={outcome} />
        <span className="flex-1" />
        <button
          type="button"
          onClick={onPrevious}
          disabled={!hasPrevious}
          aria-label="Previous event"
          className="cursor-pointer rounded p-1 text-[var(--text-2)] hover:bg-[var(--bg-2)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ArrowUp className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onNext}
          disabled={!hasNext}
          aria-label="Next event"
          className="cursor-pointer rounded p-1 text-[var(--text-2)] hover:bg-[var(--bg-2)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ArrowDown className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Close details"
          className="cursor-pointer rounded p-1 text-[var(--text-2)] hover:bg-[var(--bg-2)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 overflow-auto px-5 py-4">
        <h2 id="activity-detail-title" className="text-[17px] font-bold">
          {event.title}
        </h2>
        <p className="mt-1 text-[13px] text-[var(--text-2)]">{event.message}</p>

        {(event.error || outcome === 'error') && (
          <div className="mt-3 rounded-lg border border-[var(--red)]/30 bg-[var(--red)]/10 px-3 py-2 text-[13px] text-[var(--red)]">
            <b>{outcome === 'error' ? 'Error' : 'Warning'}:</b> {event.error ?? event.message}
          </div>
        )}

        <dl className="mt-4 grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 text-[13px]">
          <dt className="text-[var(--text-2)]">Event ID</dt>
          <dd className="break-all">{event.id}</dd>
          <dt className="text-[var(--text-2)]">Time</dt>
          <dd>{formatActivityTime(event.createdAt)}</dd>
          <dt className="text-[var(--text-2)]">Type</dt>
          <dd className="break-all">{event.type}</dd>
          <dt className="text-[var(--text-2)]">Entity</dt>
          <dd className="break-all">
            {event.entityType ?? '—'}
            {event.entityId ? ` · ${event.entityId}` : ''}
          </dd>
          {(event.projectId || event.environment) && (
            <>
              <dt className="text-[var(--text-2)]">Project</dt>
              <dd>
                {event.projectId ? (projectName ?? event.projectId) : '—'}
                {event.environment ? ` · ${event.environment}` : ''}
              </dd>
            </>
          )}
          <dt className="text-[var(--text-2)]">Trigger</dt>
          <dd>{event.trigger ?? '—'}</dd>
          <dt className="text-[var(--text-2)]">Model</dt>
          <dd className="break-all">
            {event.modelId ?? '—'}
            {event.runtime && <span className="text-[var(--text-3)]"> ({event.runtime})</span>}
          </dd>
          <dt className="text-[var(--text-2)]">Duration</dt>
          <dd>{typeof event.durationMs === 'number' ? formatDuration(event.durationMs) : '— not measured'}</dd>
          <dt className="text-[var(--text-2)]">Tokens</dt>
          <dd>
            {event.tokens
              ? `${event.tokens.prompt ?? '—'} in · ${event.tokens.completion ?? '—'} out${
                  event.tokens.total !== undefined ? ` · ${event.tokens.total} total` : ''
                }`
              : '— not reported'}
          </dd>
          <dt className="text-[var(--text-2)]">Tone</dt>
          <dd>{event.tone}</dd>
          <dt className="text-[var(--text-2)]">Cost</dt>
          <dd>{formatCost(event)}</dd>
        </dl>

        {typeof event.durationMs === 'number' && (
          <>
            <div className="mt-5 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-3)]">
              Measured duration
            </div>
            <div className="mt-2 h-3.5 rounded bg-[var(--bg-3)]">
              <div
                className="h-full rounded"
                style={{ width: '100%', backgroundColor: status.color }}
                title={`${formatDuration(event.durationMs)} measured wall-clock`}
              />
            </div>
            <p className="mt-1 text-[11px] text-[var(--text-3)]">
              Measured wall-clock for the call. No span breakdown is recorded.
            </p>
          </>
        )}

        <div className="mt-5 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-3)]">Raw event</div>
        <pre className="mt-2 max-h-[240px] overflow-auto rounded-lg border border-[var(--border-c)] bg-[var(--bg-2)] p-3 text-[11.5px] leading-relaxed">
          {JSON.stringify(event, null, 2)}
        </pre>
      </div>

      <div className="flex flex-wrap gap-2 border-t border-[var(--border-c)] px-4 py-3">
        <Button variant="outline" size="sm" onClick={onCopy}>
          <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          Copy JSON
        </Button>
        {target && (
          <Button variant="outline" size="sm" onClick={() => onOpenEntity(target)}>
            <ExternalLink className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Open in {target.label}
          </Button>
        )}
        {(outcome === 'error' || outcome === 'warning') && (
          <Button size="sm" onClick={onCreateTask}>
            <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Create task
          </Button>
        )}
      </div>
    </aside>
  );
}
