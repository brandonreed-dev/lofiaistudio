import { relativeTime } from '@/components/ui/feedback';
import { card } from '../shared/buttons';
import type { RuntimeEvent } from '@lofiaistudio/shared';

/** The tone a transition's dot gets. */
const DOT: Record<RuntimeEvent['type'], string> = {
  started: 'var(--green)',
  restarted: 'var(--green)',
  online: 'var(--green)',
  stopped: 'var(--text-3)',
  crashed: 'var(--red)',
  offline: 'var(--amber)',
};

/**
 * The recorded transitions.
 *
 * This is the mock's *Uptime & events* list, minus the uptime strip: **nothing records a
 * runtime's state over time**, so a 30-day bar chart would be fiction. What is real is the
 * transition log — written by the supervisor on every process change and by the watchdog on
 * every connectivity change — so the tab shows exactly that, newest first, with the observer
 * named on each row.
 */
export function ServerActivityView({
  events,
  onOpen,
}: {
  events: RuntimeEvent[];
  onOpen: (service: RuntimeEvent['service']) => void;
}) {
  if (events.length === 0) {
    return (
      <div className={card + ' p-8 text-center text-[13px] text-[var(--text-2)]'}>
        No runtime transitions recorded yet.
        <div className="mt-1 text-[12px] text-[var(--text-3)]">
          A transition is written when Studio starts or stops a service, when one crashes, or when a health probe
          changes its answer.
        </div>
      </div>
    );
  }

  return (
    <div className={card + ' p-2'}>
      {events.map((event) => (
        <div
          key={event.id}
          className="flex items-start gap-3 border-b border-[var(--border-c)] px-2.5 py-2 last:border-0"
        >
          <span
            aria-hidden="true"
            className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
            style={{ background: DOT[event.type] }}
          />
          <div className="min-w-0 flex-1">
            <div className="text-[13px]">
              <button
                type="button"
                className="cursor-pointer font-semibold hover:text-[var(--accent)]"
                onClick={() => onOpen(event.service)}
              >
                {event.service}
              </button>{' '}
              <span className="text-[var(--text-2)]">{event.type}</span>
              {event.detail && <span className="text-[var(--text-2)]"> — {event.detail}</span>}
            </div>
            <div className="text-[11.5px] text-[var(--text-3)]">
              {new Date(event.at).toLocaleString()} · recorded by {event.source}
              {event.runtime ? ` (${event.runtime})` : ''}
            </div>
          </div>
          <span className="shrink-0 text-[11.5px] text-[var(--text-3)]">{relativeTime(event.at)}</span>
        </div>
      ))}
    </div>
  );
}
