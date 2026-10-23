import type { Agent, TaskSchedule, Workflow } from '@lofiaistudio/shared';
import { EmptyState } from '@/components/ui/feedback';
import type { JobRun } from '../types';
import type { JobMenuAction } from './JobCardMenu';
import { JobScheduleCard } from './JobScheduleCard';

/**
 * The jobs of one tab.
 *
 * Both job tabs render this — Scheduled and Manual — so the two views cannot drift in how
 * they show a job. The only difference between them is the list they are handed, which is
 * the same "one dataset, two renderings" rule the Tasks board follows.
 *
 * The empty state is passed in rather than derived, because "no scheduled jobs yet" and "no
 * on-demand jobs yet" call for different next steps.
 */
export function JobsScheduleList({
  jobs,
  workflows,
  agents,
  runs,
  now,
  onAction,
  emptyTitle,
  emptySubtitle,
}: {
  jobs: TaskSchedule[];
  workflows: Workflow[];
  agents: Agent[];
  runs: JobRun[];
  now: Date;
  onAction: (action: JobMenuAction, schedule: TaskSchedule) => void;
  emptyTitle: string;
  emptySubtitle: string;
}) {
  if (!jobs.length) return <EmptyState title={emptyTitle} subtitle={emptySubtitle} />;

  return (
    <div className="flex flex-col gap-2.5">
      {jobs.map((schedule) => (
        <JobScheduleCard
          key={schedule.id}
          schedule={schedule}
          workflows={workflows}
          agents={agents}
          runs={runs}
          now={now}
          onAction={onAction}
        />
      ))}
    </div>
  );
}
