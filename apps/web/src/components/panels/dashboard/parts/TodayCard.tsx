import { CalendarDays, Clock, Inbox, KanbanSquare, Sparkles, Workflow } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { DashboardSummary } from '@lofiaistudio/shared';
import { relativeTime } from '@/components/ui/feedback';
import { useCollection } from '@/lib/queries/collections';
import { useInboxSummary } from '@/lib/queries/inbox';
import { pathForView } from '@/routes/routePaths';
import { nextCalendarEvent, relativeMinutes, taskDeadlines } from '../dashboardHelpers';
import { DashboardCard } from './shared/DashboardCard';

/** Five studio-wide counters, each a real collection and a real route. */
export function TodayCard({ summary, className }: { summary?: DashboardSummary | undefined; className?: string }) {
  const navigate = useNavigate();
  const { data: inbox } = useInboxSummary();
  const { data: events = [] } = useCollection('calendarEvents');
  const { data: tasks = [] } = useCollection('tasks');

  const nextEvent = nextCalendarEvent(events);
  const deadlines = taskDeadlines(tasks);
  const unread = inbox?.totalUnread ?? 0;
  const starred = inbox?.totalStarred ?? 0;

  const rows = [
    {
      icon: <Inbox size={15} />,
      label: 'Inbox',
      detail:
        unread === 0
          ? starred > 0
            ? `All caught up · ${starred} starred`
            : 'All caught up'
          : `${unread} unread${starred > 0 ? ` · ${starred} starred` : ''}`,
      view: 'inbox' as const,
    },
    {
      icon: <CalendarDays size={15} />,
      label: 'Calendar',
      detail: nextEvent ? `${nextEvent.name} · ${relativeMinutes(nextEvent.startsInMinutes)}` : 'Nothing scheduled',
      view: 'calendar' as const,
    },
    {
      icon: <KanbanSquare size={15} />,
      label: 'Board',
      detail: `${deadlines.dueThisWeek} due this week · ${deadlines.overdue} overdue`,
      view: 'tasks' as const,
    },
    {
      icon: <Clock size={15} />,
      label: 'Jobs',
      detail:
        summary && summary.jobs.enabled > 0
          ? `${summary.jobs.enabled} scheduled · next ${summary.jobs.nextRunAt ? relativeTime(summary.jobs.nextRunAt) : 'not scheduled'}`
          : 'No enabled schedules',
      view: 'jobs' as const,
    },
    {
      icon: <Workflow size={15} />,
      label: 'Workflows',
      detail: `${summary?.workflows.running ?? 0} running now`,
      view: 'workflows' as const,
    },
  ];

  return (
    <DashboardCard title="Today across your studio" icon={<Sparkles />} className={className}>
      <div className="flex flex-col">
        {rows.map((row) => (
          <button
            key={row.label}
            type="button"
            onClick={() => navigate(pathForView(row.view))}
            className="flex cursor-pointer items-center gap-2.5 border-t border-[var(--border-c)] py-2 text-left first:border-t-0 first:pt-0 hover:[&_b]:text-[var(--accent)]"
          >
            <span className="text-[var(--text-2)]">{row.icon}</span>
            <span className="min-w-0 flex-1">
              <b className="block text-[13px] font-semibold transition-colors">{row.label}</b>
              <span className="block truncate text-[11.5px] text-[var(--text-2)]">{row.detail}</span>
            </span>
            <span className="text-xs text-[var(--text-3)]">→</span>
          </button>
        ))}
      </div>
    </DashboardCard>
  );
}
