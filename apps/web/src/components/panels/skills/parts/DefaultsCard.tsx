import { Package } from 'lucide-react';
import { SEED_OUTCOME_COPY, type SeedOutcome, type SeedStatus } from '@/lib/queries/seed';

const TONE: Record<'ok' | 'warn' | 'muted' | 'accent', string> = {
  ok: 'var(--green)',
  warn: 'var(--amber)',
  muted: 'var(--text-2)',
  accent: 'var(--accent)',
};

/** Outcomes worth showing a count for, in the order they matter. */
const ORDER: SeedOutcome[] = ['imported', 'updated', 'kept-local-edits', 'removed-locally', 'unchanged'];

/**
 * What the shipped bundle did, at the top of the Skills panel.
 *
 * Renders **nothing** when bundling is off or there is no bundle — the majority case for a packaged
 * install, and a card that says "no defaults" on every launch would be noise. When there is a bundle
 * it answers the two questions the reconciliation rules create: *what did I get?* and *why is that one
 * still the way I left it?* A broken default file shows up here as an issue, because a bundle typo is
 * otherwise invisible (the file is skipped, and an Activity row scrolls away).
 */
export function DefaultsCard({ status }: { status: SeedStatus | undefined }) {
  if (!status?.enabled || !status.report) return null;
  const { report } = status;

  const counts = ORDER.map((outcome) => ({
    outcome,
    count: report.results.filter((result) => result.outcome === outcome).length,
  })).filter((entry) => entry.count > 0);
  const managed = report.results.filter((result) => result.outcome !== 'unchanged');

  return (
    <section
      aria-label="Default skills and workflows"
      className="mb-4 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4"
    >
      <div className="mb-2 flex items-center gap-2">
        <Package size={14} className="text-[var(--text-2)]" />
        <b className="text-[13.5px]">Defaults from the Studio</b>
        <span className="text-[11.5px] text-[var(--text-3)]">
          {report.results.length} item{report.results.length === 1 ? '' : 's'} · applied{' '}
          {new Date(report.at).toLocaleString()}
        </span>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {counts.map(({ outcome, count }) => (
          <span key={outcome} className="text-[12px]" style={{ color: TONE[SEED_OUTCOME_COPY[outcome].tone] }}>
            {count} {SEED_OUTCOME_COPY[outcome].label.toLowerCase()}
          </span>
        ))}
        {counts.length === 0 && <span className="text-[12px] text-[var(--text-2)]">Nothing to apply.</span>}
      </div>

      {report.issues.length > 0 && (
        <ul className="mt-2 space-y-0.5" aria-label="Bundle issues">
          {report.issues.map((issue) => (
            <li key={`${issue.file}:${issue.message}`} className="text-[11.5px]" style={{ color: 'var(--red)' }}>
              {issue.file}: {issue.message}
            </li>
          ))}
        </ul>
      )}

      {managed.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[11.5px] text-[var(--text-2)]">
            What the bundle changed, or stopped managing
          </summary>
          <ul className="mt-1 space-y-0.5">
            {managed.map((result) => (
              <li key={`${result.kind}:${result.id}`} className="text-[11.5px] text-[var(--text-2)]">
                <span style={{ color: TONE[SEED_OUTCOME_COPY[result.outcome].tone] }}>
                  {SEED_OUTCOME_COPY[result.outcome].label}
                </span>{' '}
                — {result.id}
              </li>
            ))}
          </ul>
        </details>
      )}

      {report.dir && (
        <p className="mt-2 truncate text-[11px] text-[var(--text-3)]" title={report.dir}>
          Read from {report.dir}
        </p>
      )}
    </section>
  );
}
