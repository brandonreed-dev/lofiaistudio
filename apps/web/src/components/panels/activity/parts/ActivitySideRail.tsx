import type { ReactNode } from 'react';
import { formatActivityTime, formatCount, formatDuration } from '../activityHelpers';
import type { ActivityCoverage, ActivityErrorGroup, ActivityFacetOption, ActivityModelCount } from '../types';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-4 min-w-0 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4 last:mb-0">
      <h2 className="mb-2 text-[13px] font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  return (
    <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--bg-3)]">
      <div
        className="h-full rounded-full"
        style={{ width: `${max > 0 ? (value / max) * 100 : 0}%`, backgroundColor: color }}
      />
    </div>
  );
}

/**
 * The right rail.
 *
 * Every figure is derived from the loaded, filtered rows; a section whose
 * measurement is absent says so instead of drawing an empty chart. The type
 * ring is decorative — the adjacent list carries the labels and percentages.
 */
export function ActivitySideRail({
  events,
  coverage,
  latency,
  p50,
  p90,
  p99,
  typeOptions,
  errors,
  models,
  onInvestigate,
}: {
  events: number;
  coverage: ActivityCoverage;
  latency: Array<{ label: string; count: number }>;
  p50: number | null;
  p90: number | null;
  p99: number | null;
  typeOptions: ActivityFacetOption[];
  errors: ActivityErrorGroup[];
  models: ActivityModelCount[];
  onInvestigate: (message: string) => void;
}) {
  const maxLatency = Math.max(1, ...latency.map((bucket) => bucket.count));
  const maxModel = Math.max(1, ...models.map((model) => model.count));
  const ringTotal = typeOptions.slice(0, 5).reduce((sum, option) => sum + option.count, 0) || 1;

  return (
    <div className="min-w-0">
      <Section title="Latency distribution">
        {coverage.withDuration === 0 ? (
          <p className="text-xs text-[var(--text-2)]">No event recorded a duration.</p>
        ) : (
          <>
            {latency.map((bucket) => (
              <div key={bucket.label} className="mb-1.5 flex items-center gap-2 text-[12px]">
                <span className="w-[62px] shrink-0 text-[var(--text-2)]">{bucket.label}</span>
                <Bar value={bucket.count} max={maxLatency} color="var(--accent)" />
                <span className="w-8 shrink-0 text-right tabular-nums text-[var(--text-3)]">{bucket.count}</span>
              </div>
            ))}
            <p className="mt-1 text-[11px] text-[var(--text-3)]">
              {p50 === null
                ? `${coverage.withDuration} of ${events} measured`
                : `p50 ${formatDuration(p50)} · p90 ${formatDuration(p90 ?? 0)} · p99 ${formatDuration(p99 ?? 0)}`}
            </p>
          </>
        )}
      </Section>

      <Section title="Events by type">
        {typeOptions.length === 0 ? (
          <p className="text-xs text-[var(--text-2)]">No events in this window.</p>
        ) : (
          <div className="flex items-center gap-3">
            <svg viewBox="0 0 100 100" width="96" aria-hidden="true" focusable="false" className="shrink-0">
              {(() => {
                const circumference = 2 * Math.PI * 34;
                let offset = 0;
                return typeOptions.slice(0, 5).map((option) => {
                  const length = (option.count / ringTotal) * circumference;
                  const circle = (
                    <circle
                      key={option.value}
                      r="34"
                      cx="50"
                      cy="50"
                      fill="none"
                      stroke={option.color ?? 'var(--text-3)'}
                      strokeWidth="13"
                      strokeDasharray={`${length} ${circumference - length}`}
                      strokeDashoffset={-offset}
                      transform="rotate(-90 50 50)"
                    />
                  );
                  offset += length;
                  return circle;
                });
              })()}
              <text x="50" y="52" textAnchor="middle" fontSize="15" fontWeight="700" fill="var(--text-0)">
                {ringTotal}
              </text>
            </svg>
            <div className="min-w-0 flex-1 text-[12px]">
              {typeOptions.slice(0, 5).map((option) => (
                <div key={option.value} className="flex items-center gap-1.5">
                  <i
                    className="h-2 w-2 shrink-0 rounded-sm"
                    style={{ backgroundColor: option.color ?? 'var(--text-3)' }}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 truncate">{option.label}</span>
                  <span className="text-[var(--text-3)]">{Math.round((option.count / (ringTotal || 1)) * 100)}%</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Section>

      <Section title="Top errors">
        {errors.length === 0 ? (
          <p className="text-xs text-[var(--green)]">✓ No errors in this window.</p>
        ) : (
          errors.map((error) => (
            <button
              key={error.message}
              type="button"
              onClick={() => onInvestigate(error.message)}
              className="flex w-full cursor-pointer gap-2 border-t border-[var(--border-c)] py-2 text-left first:border-0 first:pt-0 hover:[&_b]:text-[var(--accent)]"
            >
              <span className="h-fit rounded-full bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-bold text-[var(--red)]">
                {error.count}×
              </span>
              <span className="min-w-0">
                <b className="block truncate text-[12.5px] font-semibold">{error.message}</b>
                <span className="text-[11px] text-[var(--text-3)]">last seen {formatActivityTime(error.lastSeen)}</span>
              </span>
            </button>
          ))
        )}
      </Section>

      <Section title="Top models">
        {models.length === 0 ? (
          <p className="text-xs text-[var(--text-2)]">No model recorded on these events.</p>
        ) : (
          models.map((model) => (
            <div key={`${model.modelId}-${model.runtime ?? ''}`} className="mb-1.5 flex items-center gap-2 text-[12px]">
              <span className="w-[112px] shrink-0 truncate" title={model.modelId}>
                {model.modelId}
              </span>
              <Bar value={model.count} max={maxModel} color="var(--green)" />
              <span className="w-8 shrink-0 text-right tabular-nums text-[var(--text-3)]">
                {formatCount(model.count)}
              </span>
            </div>
          ))
        )}
      </Section>
    </div>
  );
}
