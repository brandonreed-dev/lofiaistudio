import type { SocialAnalytics } from '@lofiaistudio/shared';
import { card } from '../shared/buttons';
import { describeCell, describeKinds, heatmapGrid } from '../../socialAnalyticsHelpers';

/**
 * Inbound volume by weekday and hour.
 *
 * Deliberately **not** called an engagement heatmap: it counts what *arrived*, which is a real number,
 * where "when your audience engages" would need impressions we do not have. The grid is a table for
 * screen readers (`role="img"` with a label would hide 168 cells from everyone else), so each row is a
 * labelled row of cells with a `title`.
 */
export function InboundHeatmapCard({ inbound }: { inbound: SocialAnalytics['inbound'] }) {
  const { grid, max } = heatmapGrid(inbound.heatmap);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  return (
    <section className={`${card} p-4`} aria-label="Inbound volume by weekday and hour">
      <header className="mb-3">
        <h2 className="text-[13.5px] font-semibold">When things arrive</h2>
        <p className="text-[11.5px] text-[var(--text-3)]">
          {inbound.total === 0
            ? 'Nothing has arrived in this window.'
            : `${inbound.total} item${inbound.total === 1 ? '' : 's'} · ${inbound.unread} unread · ${describeKinds(inbound.byKind)}`}
          {inbound.peak ? ` · busiest ${describeCell(inbound.peak)} (${inbound.peak.count})` : ''}
        </p>
      </header>

      {inbound.total === 0 ? (
        <p className="py-6 text-center text-[12.5px] text-[var(--text-3)]">
          Run a sync, then this fills in as replies and mentions come back.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-[2px] text-[10px]">
            <caption className="sr-only">Inbound items per weekday and hour, in this machine’s local time</caption>
            <thead>
              <tr>
                <th scope="col" className="w-8">
                  {/* Every header needs a name: an empty `<th>` is an axe `empty-table-header`. */}
                  <span className="sr-only">Day</span>
                </th>
                {Array.from({ length: 24 }, (_, hour) => (
                  <th key={hour} scope="col" className="font-normal text-[var(--text-3)]">
                    {/* Only every sixth hour is printed, and the rest keep a name for a screen reader
                        rather than being blank headers. */}
                    <span aria-hidden="true">{hour % 6 === 0 ? String(hour).padStart(2, '0') : ''}</span>
                    <span className="sr-only">{`${String(hour).padStart(2, '0')}:00`}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grid.map((row, weekday) => (
                <tr key={weekday}>
                  <th scope="row" className="pr-1 text-right font-normal text-[var(--text-3)]">
                    {days[weekday]}
                  </th>
                  {row.map((count, hour) => (
                    <td
                      key={hour}
                      // The intensity is the ratio to the busiest cell, which is the only scale a
                      // sparse grid can honestly use.
                      style={{
                        background: count === 0 ? 'var(--bg-3)' : `rgba(140, 108, 255, ${0.15 + 0.85 * (count / max)})`,
                      }}
                      className="h-5 rounded-[2px]"
                      title={`${describeCell({ weekday, hour })} · ${count}`}
                    >
                      <span className="sr-only">{count}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
