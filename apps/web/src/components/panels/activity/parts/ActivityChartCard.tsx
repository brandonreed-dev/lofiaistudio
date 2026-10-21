import { useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import { ACTIVITY_STATUS_META, ACTIVITY_STATUS_ORDER, typeMeta } from '../activityCatalog';
import { eventOutcome } from '../activityHelpers';
import type { ActivityBucket } from '../types';
import { ActivityChart, type ActivityChartSegment } from './ActivityChart';

type GroupBy = 'status' | 'type';

const STATUS_SEGMENTS = (buckets: ActivityBucket[]): ActivityChartSegment[] =>
  ACTIVITY_STATUS_ORDER.map((status) => ({
    id: status,
    label: ACTIVITY_STATUS_META[status].label,
    color: ACTIVITY_STATUS_META[status].color,
    values: buckets.map((bucket) => bucket.events.filter((event) => eventOutcome(event) === status).length),
  })).filter((segment) => segment.values.some((value) => value > 0));

const TYPE_SEGMENTS = (buckets: ActivityBucket[]): ActivityChartSegment[] => {
  // Group by the catalog label, not the raw type: three workflow.* types share
  // the label "Workflow", and three identical legend entries would be noise.
  const groups = new Map<string, { label: string; color: string; values: number[] }>();
  buckets.forEach((bucket, index) => {
    for (const event of bucket.events) {
      const meta = typeMeta(event.type);
      const existing = groups.get(meta.label) ?? { label: meta.label, color: meta.color, values: buckets.map(() => 0) };
      existing.values[index] = (existing.values[index] ?? 0) + 1;
      groups.set(meta.label, existing);
    }
  });

  const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);
  const sorted = [...groups.values()].sort((a, b) => total(b.values) - total(a.values));
  const top = sorted.slice(0, 6);
  const rest = sorted.slice(6);
  if (rest.length > 0) {
    top.push({
      label: 'Other',
      color: 'var(--text-3)',
      values: buckets.map((_, index) => rest.reduce((sum, group) => sum + (group.values[index] ?? 0), 0)),
    });
  }

  return top.map((group, index) => ({ id: `type-${index}-${group.label}`, ...group }));
};

/** The chart card: grouping, legend, zoom chip and the accessible data table. */
export function ActivityChartCard({
  buckets,
  window,
  onSelectBucket,
  onClearWindow,
}: {
  buckets: ActivityBucket[];
  window: { from: string; to: string } | null;
  onSelectBucket: (bucket: ActivityBucket) => void;
  onClearWindow: () => void;
}) {
  const [groupBy, setGroupBy] = useState<GroupBy>('status');
  const [hidden, setHidden] = useState<string[]>([]);

  const segments = useMemo(
    () => (groupBy === 'status' ? STATUS_SEGMENTS(buckets) : TYPE_SEGMENTS(buckets)),
    [buckets, groupBy],
  );
  const visible = segments.filter((segment) => !hidden.includes(segment.id));
  const totals = buckets.map((_, index) => visible.reduce((sum, segment) => sum + (segment.values[index] ?? 0), 0));
  const hasEvents = buckets.some((bucket) => bucket.events.length > 0);
  const nothingVisible = hasEvents && visible.length === 0;

  const toggle = (id: string) =>
    setHidden((current) => (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]));

  return (
    <section className="mb-4 min-w-0 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-c)] px-4 py-3">
        <b className="text-sm font-semibold">Events over time</b>
        <span className="text-xs text-[var(--text-3)]">Click a bar to zoom into a window</span>
        <span className="flex-1" />
        {window && (
          <button
            type="button"
            onClick={onClearWindow}
            className="cursor-pointer rounded-full border border-[var(--accent)] bg-[var(--accent)]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]"
            title="Clear the zoomed window"
          >
            Window: {new Date(window.from).toLocaleString()} → {new Date(window.to).toLocaleTimeString()} ✕
          </button>
        )}
        <div className="flex rounded-lg bg-[var(--bg-3)] p-0.5" role="group" aria-label="Group chart by">
          {(['status', 'type'] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={groupBy === option}
              onClick={() => setGroupBy(option)}
              className={cn(
                'cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium capitalize',
                groupBy === option
                  ? 'bg-[var(--bg-1)] text-[var(--text-0)] shadow-sm'
                  : 'text-[var(--text-2)] hover:text-[var(--text-0)]',
              )}
            >
              {option}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 py-3">
        <div className="mb-2 flex flex-wrap gap-x-3 gap-y-1">
          {segments.map((segment) => (
            <button
              key={segment.id}
              type="button"
              aria-pressed={!hidden.includes(segment.id)}
              onClick={() => toggle(segment.id)}
              className={cn(
                'flex cursor-pointer items-center gap-1.5 text-[11.5px]',
                hidden.includes(segment.id) ? 'opacity-40' : 'text-[var(--text-2)]',
              )}
            >
              <i className="h-2 w-2 rounded-sm" style={{ backgroundColor: segment.color }} aria-hidden="true" />
              {segment.label}
            </button>
          ))}
        </div>

        {!hasEvents ? (
          <div className="py-12 text-center text-xs text-[var(--text-2)]">No events in this window.</div>
        ) : nothingVisible ? (
          <div className="py-12 text-center text-xs text-[var(--text-2)]">All series are hidden.</div>
        ) : (
          <ActivityChart buckets={buckets} segments={visible} onSelectBucket={onSelectBucket} />
        )}

        <details className="mt-2 text-xs text-[var(--text-2)]">
          <summary className="cursor-pointer select-none">Data table</summary>
          <table className="mt-2 w-full text-left">
            <caption className="sr-only">Events per bucket, with a zoom action</caption>
            <thead>
              <tr>
                <th scope="col" className="py-1 font-semibold">
                  Bucket
                </th>
                <th scope="col" className="py-1 text-right font-semibold">
                  Events
                </th>
                <th scope="col" className="py-1 text-right font-semibold">
                  <span className="sr-only">Zoom</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {buckets.map((bucket, index) => (
                <tr key={`${bucket.start.toISOString()}-row`} className="border-t border-[var(--border-c)]">
                  <td className="py-1">{bucket.label}</td>
                  <td className="py-1 text-right tabular-nums">{totals[index] ?? 0}</td>
                  <td className="py-1 text-right">
                    <button
                      type="button"
                      onClick={() => onSelectBucket(bucket)}
                      className="cursor-pointer text-[var(--accent)] hover:underline"
                    >
                      Zoom
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </div>
    </section>
  );
}
