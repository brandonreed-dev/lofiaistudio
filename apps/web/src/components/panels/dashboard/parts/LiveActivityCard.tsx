import { Activity } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { DashboardSummary } from '@lofiaistudio/shared';
import { relativeTime } from '@/components/ui/feedback';
import { pathForView } from '@/routes/routePaths';
import { STATUS_TONE_COLOR } from '../dashboardCatalog';
import { DashboardCard } from './shared/DashboardCard';

/** The newest activity rows, with the tone colour the Activity panel uses. */
export function LiveActivityCard({
  summary,
  className,
}: {
  summary?: DashboardSummary | undefined;
  className?: string;
}) {
  const navigate = useNavigate();
  const activity = summary?.activity ?? [];

  return (
    <DashboardCard
      title="Live activity"
      icon={<Activity />}
      className={className}
      bodyClassName="p-0"
      action={
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full border border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--green)]">
            <span className="h-[6px] w-[6px] animate-[pulse_2s_ease-in-out_infinite] rounded-full bg-current" />
            live
          </span>
          <button
            type="button"
            onClick={() => navigate(pathForView('activity'))}
            className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-[var(--accent)]"
          >
            Open
          </button>
        </div>
      }
    >
      {activity.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-[var(--text-2)]">
          Activity will appear here as workflows and generations run.
        </div>
      ) : (
        <div className="max-h-[320px] overflow-y-auto">
          {activity.map((event) => (
            <div key={event.id} className="flex gap-2.5 border-t border-[var(--border-c)] px-4 py-2.5 first:border-t-0">
              <span
                className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                style={{ background: STATUS_TONE_COLOR[event.tone] ?? 'var(--text-2)' }}
              />
              <div className="min-w-0 flex-1 text-[12.5px]">
                <strong className="font-semibold">{event.title}</strong>{' '}
                <span className="text-[var(--text-1)]">{event.message}</span>
                <div className="mt-0.5 text-[11px] text-[var(--text-3)]">{relativeTime(event.createdAt)}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </DashboardCard>
  );
}
