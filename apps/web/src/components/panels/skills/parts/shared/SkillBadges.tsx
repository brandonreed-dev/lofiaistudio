import { AlertTriangle, Clock, History } from 'lucide-react';
import type { SkillRunStatus, SkillVersion } from '@lofiaistudio/shared';
import { cn } from '@/lib/utils';
import {
  categoryColour,
  SKILL_EXECUTION_META,
  SKILL_RUN_STATUS_META,
  type SkillExecutionType,
} from '../../skillCatalog';
import type { SkillAvailability } from '../../types';

/**
 * The chips the table, the grid and the editor all render.
 *
 * One module so a category chip cannot look different in the list and the editor — and so the
 * execution label, which is the one place the panel says what a skill actually *does*, has a
 * single definition.
 */

/** A category, with its stable colour. */
export function SkillCategoryChip({ category, className }: { category: string; className?: string }) {
  const label = category || 'Uncategorised';
  const colour = categoryColour(label);
  return (
    <span
      className={cn('inline-flex items-center rounded-xl border px-2 py-0.5 text-[11px] font-semibold', className)}
      style={{
        borderColor: `color-mix(in srgb, ${colour} 25%, transparent)`,
        background: `color-mix(in srgb, ${colour} 12%, transparent)`,
        color: colour,
      }}
    >
      {label}
    </span>
  );
}

/** How a skill executes. `internal` is deliberately styled as muted, not as a feature. */
export function SkillExecutionChip({
  executionType,
  className,
}: {
  // `| undefined` because a skill's stored `executionType` is optional and the caller passes it
  // straight through — under `exactOptionalPropertyTypes` an optional prop does not accept an
  // explicit `undefined` without saying so.
  executionType?: SkillExecutionType | undefined;
  className?: string;
}) {
  const meta = SKILL_EXECUTION_META[executionType ?? 'internal'];
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-xl border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold',
        className,
      )}
      style={{ color: meta.colour }}
      title={meta.hint}
    >
      {meta.label}
    </span>
  );
}

/** How a run ended. `skipped` is neither success nor failure, and is styled to say so. */
export function SkillRunStatusBadge({ status, className }: { status: SkillRunStatus; className?: string }) {
  const meta = SKILL_RUN_STATUS_META[status];
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-xl border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold',
        className,
      )}
      style={{ color: meta.colour }}
    >
      {meta.label}
    </span>
  );
}

/**
 * The "needs something" chip.
 *
 * Rendered only when a skill really cannot run — a declared runtime that is offline or absent, or
 * a configuration the executor would refuse. It says *what* is missing rather than just "error",
 * because that is the whole value of the chip.
 */
export function SkillAvailabilityChip({ availability }: { availability: SkillAvailability }) {
  if (!availability.unavailable) return null;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-xl border border-[rgba(229,72,77,0.25)] bg-[rgba(229,72,77,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--red)]"
      title={availability.reason}
    >
      <AlertTriangle size={11} />
      {availability.requires ? `Needs ${availability.requires}` : 'Misconfigured'}
    </span>
  );
}

/**
 * The version chip.
 *
 * `v3` reads straight from the newest published version; `edited since` is added when the stored
 * skill no longer matches it. A skill nobody has published reads "unversioned" rather than `v0` —
 * there is no version zero.
 */
export function SkillVersionChip({
  version,
  editedSince,
  className,
}: {
  version?: SkillVersion | undefined;
  editedSince: boolean;
  className?: string;
}) {
  if (!version) {
    return (
      <span className={cn('text-[11px] text-[var(--text-3)]', className)} title="No version has been published">
        unversioned
      </span>
    );
  }
  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-1.5 py-px font-mono text-[11px] font-semibold text-[var(--text-1)]">
        <History size={10} />v{version.versionNumber}
      </span>
      {editedSince && (
        <span
          className="inline-flex items-center gap-1 text-[11px] text-[var(--amber)]"
          title="The skill has changed since this version was published"
        >
          <Clock size={10} />
          edited
        </span>
      )}
    </span>
  );
}
