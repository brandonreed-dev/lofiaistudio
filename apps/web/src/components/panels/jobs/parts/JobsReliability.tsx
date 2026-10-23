import { jobRateTone } from '../jobCatalog';
import type { JobReliabilityRow } from '../jobHelpers';
import { JobTonePill } from './shared/JobBadges';

/**
 * Success rate per job, busiest first.
 *
 * A job with nothing finished shows `—` rather than `0%`: a cancellation is not a failure, so
 * a job whose only runs were cancelled has no rate to report at all. A job that has never run
 * is not listed.
 */
export function JobsReliability({ rows }: { rows: JobReliabilityRow[] }) {
  return (
    <section className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4">
      <h2 className="mb-2.5 text-sm font-semibold">Reliability by job</h2>

      {rows.length === 0 ? (
        <p className="text-xs text-[var(--text-2)]">No job has run yet.</p>
      ) : (
        <ul className="flex flex-col">
          {rows.map((row) => (
            <li
              key={row.jobId}
              className="flex items-center gap-2.5 border-t border-[var(--border-c)] py-2 text-[13px] first:border-t-0"
            >
              <span className="min-w-0 flex-1 truncate">{row.name}</span>
              <span className="shrink-0 text-xs text-[var(--text-2)]">
                {row.runs} run{row.runs === 1 ? '' : 's'}
              </span>
              <JobTonePill tone={jobRateTone(row.successRate)} className="shrink-0">
                {row.successRate === null ? '—' : `${Math.round(row.successRate)}%`}
              </JobTonePill>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
