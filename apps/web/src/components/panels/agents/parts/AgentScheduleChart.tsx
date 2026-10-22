import { useMemo, useState } from 'react';
import type { Agent, TaskSchedule } from '@lofiaistudio/shared';
import { scheduledRunsByDay, type ScheduledDay } from '../agentHelpers';
import type { AgentRunStats } from '../types';

type ChartView = 'runs' | 'scheduled';

const DAY_LABEL = new Intl.DateTimeFormat(undefined, { weekday: 'short' });

/**
 * The last seven days of agent work, or the next seven days of scheduled work.
 *
 * Both views are measurements: the first counts recorded runs, the second counts
 * schedules that will actually fire (enabled, with a computed next run). Neither
 * synthesises a series — an agent with no runs is simply absent from the stack, and an
 * empty day is a genuinely empty bar.
 */
export function AgentScheduleChart({
  agents,
  stats,
  dayKeys,
  schedules,
}: {
  agents: Agent[];
  stats: Map<string, AgentRunStats>;
  dayKeys: string[];
  schedules: TaskSchedule[];
}) {
  const [view, setView] = useState<ChartView>('runs');

  const runsByDay = useMemo(
    () =>
      dayKeys.map((date, index) => {
        const perAgent = agents
          .map((agent) => ({ agent, count: stats.get(agent.id)?.series[index] ?? 0 }))
          .filter((entry) => entry.count > 0);
        return {
          date,
          total: perAgent.reduce((sum, entry) => sum + entry.count, 0),
          perAgent: perAgent.map((entry) => ({
            agentId: entry.agent.id,
            name: entry.agent.name,
            color: entry.agent.colorA,
            count: entry.count,
          })),
        };
      }),
    [agents, dayKeys, stats],
  );

  const scheduledByDay = useMemo(() => scheduledRunsByDay(schedules, agents, dayKeys), [agents, dayKeys, schedules]);
  const days: ScheduledDay[] = view === 'runs' ? runsByDay : scheduledByDay;
  const peak = Math.max(1, ...days.map((day) => day.total));
  const total = days.reduce((sum, day) => sum + day.total, 0);

  const legend = useMemo(() => {
    const entries = new Map<string, { name: string; color: string }>();
    for (const day of days) {
      for (const slice of day.perAgent) {
        if (!entries.has(slice.agentId)) entries.set(slice.agentId, { name: slice.name, color: slice.color });
      }
    }
    return [...entries.values()];
  }, [days]);

  return (
    <section className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <strong className="text-[13.5px]">
          {view === 'runs' ? 'Agent work · last 7 days' : 'Scheduled runs · next 7 days'}
        </strong>
        <span className="text-[12px] text-[var(--text-3)]">
          {total === 0 ? 'nothing recorded' : `${total} ${view === 'runs' ? 'runs' : 'scheduled runs'}`}
        </span>
        <div className="ml-auto inline-flex rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-0.5">
          <ViewButton active={view === 'runs'} onClick={() => setView('runs')}>
            Runs
          </ViewButton>
          <ViewButton active={view === 'scheduled'} onClick={() => setView('scheduled')}>
            Scheduled
          </ViewButton>
        </div>
      </div>

      <div className="flex h-[120px] items-end gap-2" role="img" aria-label={chartSummary(days, view)}>
        {days.map((day) => (
          <div key={day.date} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <div className="flex h-[100px] w-full items-end justify-center">
              <div className="flex w-full max-w-[34px] flex-col-reverse overflow-hidden rounded-t-[3px]">
                {day.perAgent.map((slice) => (
                  <div
                    key={slice.agentId}
                    title={`${slice.name}: ${slice.count}`}
                    style={{ background: slice.color, height: `${(slice.count / peak) * 100}px` }}
                  />
                ))}
              </div>
            </div>
            <span className="truncate text-[10.5px] text-[var(--text-3)]">
              {DAY_LABEL.format(new Date(`${day.date}T00:00:00`))}
            </span>
          </div>
        ))}
      </div>

      {legend.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-3">
          {legend.map((entry) => (
            <span key={entry.name} className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-2)]">
              <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: entry.color }} aria-hidden="true" />
              {entry.name}
            </span>
          ))}
        </div>
      )}
      {total === 0 && (
        <p className="mt-2 text-[11.5px] text-[var(--text-3)]">
          {view === 'runs'
            ? 'No agent runs in this window yet.'
            : 'No agent is on a schedule. A schedule runs an agent when it names one.'}
        </p>
      )}
    </section>
  );
}

function ViewButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`cursor-pointer rounded border-0 px-3 py-[5px] text-[12.5px] font-medium transition-colors ${
        active ? 'bg-[var(--bg-4)] text-[var(--text-0)]' : 'text-[var(--text-2)]'
      }`}
    >
      {children}
    </button>
  );
}

/** The chart's accessible summary, since the bars themselves are decorative. */
function chartSummary(days: ScheduledDay[], view: ChartView): string {
  const total = days.reduce((sum, day) => sum + day.total, 0);
  if (total === 0) return view === 'runs' ? 'No agent runs in the last 7 days.' : 'No scheduled agent runs.';
  const busiest = days.reduce((best, day) => (day.total > best.total ? day : best), days[0]!);
  return `${total} ${view === 'runs' ? 'runs' : 'scheduled runs'} across 7 days; busiest day ${busiest.date} with ${busiest.total}.`;
}
