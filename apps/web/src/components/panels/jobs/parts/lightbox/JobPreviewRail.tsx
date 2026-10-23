import { describeCron, isValidCron, jobEventLabel, nextRuns } from '@lofiaistudio/shared';
import { composeCron } from '../../jobEditorHelpers';
import { formatCountdown } from '../../jobHelpers';
import type { JobDraft } from '../../types';

/**
 * The editor's preview rail: what the draft's controls actually mean.
 *
 * The label and the next five runs both come from the same shared cron helpers the scheduler
 * ticks on, so the rail cannot promise a run the tick would not make. An expression the parser
 * rejects says so here rather than after a save.
 *
 * For a manual or event-driven job there is nothing to expand, so the rail states the wiring
 * instead — which is the thing worth double-checking on those two.
 */
export function JobPreviewRail({ draft, now = new Date() }: { draft: JobDraft; now?: Date }) {
  if (draft.trigger !== 'schedule') {
    return (
      <div className="flex flex-col gap-3 p-4">
        <RailHeading />
        <p className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-2 text-[13px]">
          {draft.trigger === 'event' ? (
            <>
              When <b>{draft.event ? jobEventLabel(draft.event).toLowerCase() : 'an event is chosen'}</b>, run{' '}
              <b>{draft.name.trim() || 'this job'}</b>.
            </>
          ) : (
            <>
              Run <b>{draft.name.trim() || 'this job'}</b> whenever you press Run — nothing fires it on its own.
            </>
          )}
        </p>
      </div>
    );
  }

  const cron = composeCron(draft.schedule);
  const valid = isValidCron(cron);
  const runs = valid ? nextRuns(cron, 5, now) : [];

  return (
    <div className="flex flex-col gap-3 p-4">
      <RailHeading />

      {valid ? (
        <>
          <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-2">
            <div className="text-[13.5px] font-semibold">{describeCron(cron)}</div>
            <code className="text-[11.5px] text-[var(--text-2)]">{cron}</code>
          </div>

          <ul className="flex flex-col">
            {runs.map((iso) => (
              <li
                key={iso}
                className="flex items-baseline gap-2 border-t border-[var(--border-c)] py-1.5 text-xs first:border-t-0"
              >
                <span>
                  {new Date(iso).toLocaleString(undefined, {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </span>
                <span className="ml-auto text-[var(--text-2)]">
                  in {formatCountdown(Date.parse(iso) - now.getTime())}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="rounded-[10px] border border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] px-3 py-2 text-[13px] text-[var(--red)]">
          “{cron}” is not a schedule the Studio can run.
        </p>
      )}
    </div>
  );
}

function RailHeading() {
  return <h3 className="text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-2)]">{`Next runs`}</h3>;
}
