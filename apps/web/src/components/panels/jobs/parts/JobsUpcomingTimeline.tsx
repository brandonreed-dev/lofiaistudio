import { JOB_TIMELINE_HOURS } from '../jobCatalog';
import type { JobUpcomingLane } from '../types';

/**
 * When the scheduled jobs will fire in the next 24 hours.
 *
 * The dots come from `upcomingLanes`, which expands each job's expression with the same
 * `nextRuns` the editor's preview rail uses — so the timeline, the preview and the tick
 * cannot disagree about when a job runs.
 *
 * A lane that reached the per-job cap says so, in the header and on the lane itself: a
 * minute-by-minute job has 1,440 runs in a day, and a band that simply stopped after three
 * hours would read as though the job had.
 *
 * The chart is `role="img"` with a label that names every lane and its count, because an
 * SVG of dots is otherwise invisible to a screen reader.
 */

const WIDTH = 900;
const LANE_HEIGHT = 34;
const AXIS_LEFT = 150;
const TICK_HOURS = 3;

export function JobsUpcomingTimeline({ lanes, now }: { lanes: JobUpcomingLane[]; now: Date }) {
  const from = now.getTime();
  const span = JOB_TIMELINE_HOURS * 3_600_000;
  const height = Math.max(1, lanes.length) * LANE_HEIGHT + 26;
  const x = (time: number) => AXIS_LEFT + ((time - from) / span) * (WIDTH - AXIS_LEFT);

  const total = lanes.reduce((sum, lane) => sum + lane.times.length, 0);
  const anyTruncated = lanes.some((lane) => lane.truncated);
  const ticks = Array.from({ length: JOB_TIMELINE_HOURS / TICK_HOURS + 1 }, (_, index) => index * TICK_HOURS);

  const label = lanes.length
    ? lanes.map((lane) => `${lane.jobName}: ${lane.times.length} run${lane.times.length === 1 ? '' : 's'}`).join('. ')
    : 'Nothing scheduled';

  return (
    <section className="mb-3.5 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4">
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">Upcoming runs · next {JOB_TIMELINE_HOURS} hours</h2>
        <span className="flex-1" />
        <span className="text-xs text-[var(--text-2)]">
          {lanes.length === 0 ? 'No active scheduled jobs' : `${total}${anyTruncated ? '+' : ''} runs scheduled`}
        </span>
      </div>

      {lanes.length === 0 ? (
        <p className="text-xs text-[var(--text-2)]">
          Nothing the tick will fire in the next {JOB_TIMELINE_HOURS} hours.
        </p>
      ) : (
        <svg viewBox={`0 0 ${WIDTH} ${height}`} width="100%" className="block" role="img" aria-label={label}>
          {ticks.map((hour) => (
            <g key={hour}>
              <line
                x1={x(from + hour * 3_600_000)}
                x2={x(from + hour * 3_600_000)}
                y1={4}
                y2={height - 18}
                stroke="var(--border-c)"
              />
              <text
                x={x(from + hour * 3_600_000)}
                y={height - 4}
                textAnchor="middle"
                fontSize={10}
                fill="var(--text-2)"
              >
                {hour === 0 ? 'now' : `+${hour}h`}
              </text>
            </g>
          ))}

          {lanes.map((lane, index) => {
            const y = index * LANE_HEIGHT + 20;
            return (
              <g key={lane.jobId}>
                <text x={0} y={y + 4} fontSize={12} fill="var(--text-0)">
                  {lane.jobName.length > 20 ? `${lane.jobName.slice(0, 19)}…` : lane.jobName}
                </text>
                <line x1={AXIS_LEFT} x2={WIDTH} y1={y} y2={y} stroke="var(--border-c)" strokeDasharray="2 3" />
                {lane.times.map((time) => (
                  <circle key={time} cx={x(time)} cy={y} r={5} fill="var(--accent)">
                    <title>{new Date(time).toLocaleString()}</title>
                  </circle>
                ))}
                {lane.truncated ? (
                  <text x={WIDTH - 2} y={y + 4} textAnchor="end" fontSize={11} fill="var(--text-2)">
                    …
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      )}

      {anyTruncated ? (
        <p className="mt-1 text-[11px] text-[var(--text-3)]">
          A lane marked … fires more often than the chart draws; the count above is a floor.
        </p>
      ) : null}
    </section>
  );
}
