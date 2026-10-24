import { Star, Wrench } from 'lucide-react';
import { Sparkline } from '@/components/ui/metrics';
import { formatCount, formatRunDuration } from '@/lib/formatMetrics';
import type { SkillEntry } from '../../types';
import type { SkillActions } from '../../hooks/useSkillActions';
import { categoryColour } from '../../skillCatalog';
import { isFailing } from '../../skillHelpers';
import { SkillMenu } from './SkillMenu';
import { SkillAvailabilityChip, SkillCategoryChip, SkillExecutionChip, SkillVersionChip } from '../shared/SkillBadges';

/**
 * The installed list as a table.
 *
 * A real `<table>` with `<th scope="col">`, and the **name is the button** that opens the editor —
 * the row itself has no click handler and is not a tab stop, so nothing interactive nests inside a
 * clickable row (the rule the Activity and Models panels follow; the panel this replaces had a
 * `<tr onClick>` with four buttons inside it).
 *
 * The checkbox and the star are siblings of that button, not children, which is what keeps both
 * reachable by keyboard.
 */
export function SkillTable({
  entries,
  actions,
  selection,
  onToggleSelected,
  onToggleStar,
}: {
  entries: SkillEntry[];
  actions: SkillActions;
  selection: string[];
  onToggleSelected: (skillId: string) => void;
  onToggleStar: (skillId: string) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
      <table className="w-full border-collapse text-[13px] [&_tbody_td]:border-t [&_tbody_td]:border-[var(--border-c)] [&_tbody_td]:px-3 [&_tbody_td]:py-2.5 [&_tbody_td]:align-middle [&_tbody_tr:hover]:bg-[var(--bg-2)] [&_thead_th]:border-b [&_thead_th]:border-[var(--border-c)] [&_thead_th]:px-3 [&_thead_th]:py-2.5 [&_thead_th]:text-left [&_thead_th]:text-[11.5px] [&_thead_th]:font-semibold [&_thead_th]:uppercase [&_thead_th]:tracking-[0.05em] [&_thead_th]:text-[var(--text-2)]">
        <thead>
          <tr>
            <th className="w-8" aria-label="Select" />
            <th className="w-8" aria-label="Starred" />
            <th>Skill</th>
            <th>Category</th>
            <th>Execution</th>
            <th>Used by</th>
            <th>Runs (7d)</th>
            <th>Latency</th>
            <th>Success</th>
            <th className="w-24" aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <SkillRow
              key={entry.skill.id}
              entry={entry}
              actions={actions}
              selected={selection.includes(entry.skill.id)}
              onToggleSelected={() => onToggleSelected(entry.skill.id)}
              onToggleStar={() => onToggleStar(entry.skill.id)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Who references the skill, for the "Used by" cell's tooltip. */
function usedByTitle(entry: SkillEntry): string {
  const { associations } = entry;
  if (associations.total === 0) return 'Nothing references this skill yet';
  const parts: string[] = [];
  if (associations.agents > 0) parts.push(`agents: ${associations.agentNames.join(', ')}`);
  if (associations.workflows > 0) parts.push(`workflows: ${associations.workflowNames.join(', ')}`);
  return parts.join(' · ');
}

/** One row. Local to the table: nothing else renders this shape. */
function SkillRow({
  entry,
  actions,
  selected,
  onToggleSelected,
  onToggleStar,
}: {
  entry: SkillEntry;
  actions: SkillActions;
  selected: boolean;
  onToggleSelected: () => void;
  onToggleStar: () => void;
}) {
  const { skill, stats, associations, availability, version, editedSinceVersion, isStarred } = entry;
  const colour = categoryColour(skill.category);

  return (
    <tr className={skill.enabled ? undefined : 'opacity-60'}>
      <td>
        <input
          type="checkbox"
          className="cursor-pointer accent-[var(--accent)]"
          checked={selected}
          onChange={onToggleSelected}
          aria-label={`Select ${skill.name}`}
        />
      </td>
      <td>
        <button
          type="button"
          onClick={onToggleStar}
          aria-label={isStarred ? `Unstar ${skill.name}` : `Star ${skill.name}`}
          aria-pressed={isStarred}
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
        >
          <Star
            size={12}
            fill={isStarred ? 'currentColor' : 'none'}
            className={isStarred ? 'text-[var(--amber)]' : undefined}
          />
        </button>
      </td>
      <td className="min-w-[260px]">
        <div className="flex items-start gap-2.5">
          <span
            className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg [&>svg]:h-3.5 [&>svg]:w-3.5"
            style={{ background: `color-mix(in srgb, ${colour} 14%, transparent)`, color: colour }}
            aria-hidden="true"
          >
            <Wrench />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {/* The name is the control. */}
              <button
                type="button"
                onClick={() => actions.open(skill, 'overview')}
                className="cursor-pointer truncate border-0 bg-transparent p-0 text-left font-mono text-[12.5px] font-semibold text-[var(--text-0)] hover:text-[var(--accent)]"
              >
                {skill.name}
              </button>
              <SkillVersionChip version={version} editedSince={editedSinceVersion} />
              <SkillAvailabilityChip availability={availability} />
              {!skill.enabled && (
                <span className="rounded-xl border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-2)]">
                  disabled
                </span>
              )}
            </div>
            {skill.description && (
              <div className="mt-0.5 line-clamp-1 text-[12px] text-[var(--text-2)]">{skill.description}</div>
            )}
          </div>
        </div>
      </td>
      <td>
        <SkillCategoryChip category={skill.category} />
      </td>
      <td>
        <SkillExecutionChip executionType={skill.executionType} />
      </td>
      <td className="whitespace-nowrap text-[12.5px] text-[var(--text-1)]" title={usedByTitle(entry)}>
        {associations.total}
      </td>
      <td className="w-[150px]">
        <div className="flex items-center gap-2">
          <span className="w-10 shrink-0 text-right tabular-nums">{formatCount(stats.runs)}</span>
          <span className="w-[90px] shrink-0">
            <Sparkline values={stats.series} color={colour} />
          </span>
        </div>
      </td>
      <td className="whitespace-nowrap text-[12.5px] text-[var(--text-1)]">
        {stats.avgDurationMs === null ? '—' : formatRunDuration(stats.avgDurationMs)}
      </td>
      <td className="whitespace-nowrap text-[12.5px]">
        {stats.successRate === null ? (
          <span className="text-[var(--text-3)]">—</span>
        ) : (
          <span style={{ color: isFailing(entry) ? 'var(--amber)' : 'var(--green)' }}>
            {stats.successRate.toFixed(0)}%
          </span>
        )}
      </td>
      <td>
        <div className="flex justify-end">
          <SkillMenu entry={entry} actions={actions} />
        </div>
      </td>
    </tr>
  );
}
