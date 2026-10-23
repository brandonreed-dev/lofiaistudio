import { Fragment } from 'react';
import type { JobHeatmap } from '../jobHelpers';

/**
 * Runs by weekday and hour, over the window every other figure uses.
 *
 * Monday-first, matching the mock's rows. A cell's fill is its run count relative to the
 * busiest hour; an hour that saw a failure is red, which is the one thing on this card that
 * is not a magnitude. Each cell carries a `title` so the numbers are reachable without
 * reading the colour.
 */

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const HOUR_STEP = 6;

export function JobsRunHeatmap({ heatmap }: { heatmap: JobHeatmap }) {
  return (
    <section className="mb-3.5 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4">
      <h2 className="mb-2.5 text-sm font-semibold">Run heatmap · this week</h2>

      <div className="grid gap-0.5" style={{ gridTemplateColumns: '30px repeat(24, minmax(0, 1fr))' }}>
        <div />
        {Array.from({ length: 24 / HOUR_STEP }, (_, index) => (
          <div key={index} className="text-[10px] text-[var(--text-2)]" style={{ gridColumn: `span ${HOUR_STEP}` }}>
            {hourLabel(index * HOUR_STEP)}
          </div>
        ))}

        {DAY_LABELS.map((day, dayIndex) => (
          <Fragment key={day}>
            <div className="pt-0.5 text-[10px] text-[var(--text-2)]">{day}</div>
            {heatmap.cells[dayIndex]?.map((cell, hour) => (
              <div
                key={hour}
                className="aspect-square rounded-[3px]"
                title={`${day} ${hourLabel(hour)}: ${cell.runs} run${cell.runs === 1 ? '' : 's'}${
                  cell.failed ? `, ${cell.failed} failed` : ''
                }`}
                style={{
                  background: cell.failed ? 'var(--red)' : 'var(--accent)',
                  opacity: cell.runs ? 0.25 + (cell.runs / heatmap.max) * 0.75 : 0.08,
                }}
              />
            ))}
          </Fragment>
        ))}
      </div>

      <p className="mt-2 text-xs text-[var(--text-2)]">
        {heatmap.total} run{heatmap.total === 1 ? '' : 's'} this week · <span style={{ color: 'var(--red)' }}>■</span>{' '}
        hours with a failure
      </p>
    </section>
  );
}

/** `6a` / `12p` — the compact hour label the rail uses. */
function hourLabel(hour: number): string {
  return `${hour % 12 || 12}${hour < 12 ? 'a' : 'p'}`;
}
