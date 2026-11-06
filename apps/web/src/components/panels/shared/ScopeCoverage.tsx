import { defined } from '@lofiaistudio/shared';

interface ScopeCoverageProps {
  /** `All projects` or the selected project's name — the scope the figures below are cut to. */
  scopeLabel: string;
  /** Rows the scope allows. */
  inScope: number;
  /** Rows in the same window that carry **no** project at all; they resolve to `Internal`. */
  unattributed: number;
  /** Every row in the window, before the scope. */
  total: number;
}

/**
 * What a scoped figure is cut from.
 *
 * A project scope on an observability panel is a claim about a *subset*, and the two ways it can
 * mislead are opposite: a bare "0" reads as "nothing happened" when the truth is "nothing happened
 * **here**", and an unqualified count reads as the whole studio. So the caption states the fraction
 * it drew (n of m) and, separately, how many rows could not be attributed — those are the ones created
 * before scoping existed, and calling them "missing" would be wrong: they are `Internal`, and
 * `All projects` still shows them.
 *
 * Renders nothing when there is nothing to explain (`total === 0`): a caption over an empty window
 * would be noise, and the panel's own empty state already says what it means.
 */
export function ScopeCoverage({ scopeLabel, inScope, unattributed, total }: ScopeCoverageProps) {
  if (total === 0) return null;

  const unattributedNote =
    unattributed === 0
      ? null
      : `${unattributed} of ${total} predate project attribution and count as Internal — All projects includes them.`;

  return (
    <p
      className="mb-3 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-2 text-[12.5px] text-[var(--text-2)]"
      data-testid="scope-coverage"
    >
      Showing <strong className="font-semibold text-[var(--text-0)]">{inScope}</strong> of {total} in{' '}
      <strong className="font-semibold text-[var(--text-0)]">{scopeLabel}</strong>.
      {defined('note', unattributedNote) ? ` ${unattributedNote}` : null}
    </p>
  );
}
