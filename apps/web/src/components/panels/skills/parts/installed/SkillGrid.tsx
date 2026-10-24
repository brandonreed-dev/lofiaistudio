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
 * The installed list as cards.
 *
 * The same data as the table, rendered for a narrow window. The **name is the button**, the star
 * and the `⋯` menu are siblings of it, and the card itself is not a click target — so no control
 * nests inside another (the Models/Tasks rule).
 */
export function SkillGrid({
  entries,
  actions,
  onToggleStar,
}: {
  entries: SkillEntry[];
  actions: SkillActions;
  onToggleStar: (skillId: string) => void;
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3.5">
      {entries.map((entry) => (
        <SkillCard
          key={entry.skill.id}
          entry={entry}
          actions={actions}
          onToggleStar={() => onToggleStar(entry.skill.id)}
        />
      ))}
    </div>
  );
}

function SkillCard({
  entry,
  actions,
  onToggleStar,
}: {
  entry: SkillEntry;
  actions: SkillActions;
  onToggleStar: () => void;
}) {
  const { skill, stats, availability, version, editedSinceVersion, isStarred } = entry;
  const colour = categoryColour(skill.category);

  return (
    <div
      className={`flex flex-col gap-2 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4 ${skill.enabled ? '' : 'opacity-60'}`}
    >
      <div className="flex items-start gap-2.5">
        <span
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg [&>svg]:h-4 [&>svg]:w-4"
          style={{ background: `color-mix(in srgb, ${colour} 14%, transparent)`, color: colour }}
          aria-hidden="true"
        >
          <Wrench />
        </span>
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => actions.open(skill, 'overview')}
            className="block w-full cursor-pointer truncate border-0 bg-transparent p-0 text-left font-mono text-[12.5px] font-semibold text-[var(--text-0)] hover:text-[var(--accent)]"
          >
            {skill.name}
          </button>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <SkillCategoryChip category={skill.category} />
            <SkillExecutionChip executionType={skill.executionType} />
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleStar}
          aria-label={isStarred ? `Unstar ${skill.name}` : `Star ${skill.name}`}
          aria-pressed={isStarred}
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)]"
        >
          <Star
            size={12}
            fill={isStarred ? 'currentColor' : 'none'}
            className={isStarred ? 'text-[var(--amber)]' : undefined}
          />
        </button>
      </div>

      {skill.description && <p className="m-0 line-clamp-2 text-[12.5px] text-[var(--text-2)]">{skill.description}</p>}

      <div className="flex flex-wrap items-center gap-1.5">
        <SkillVersionChip version={version} editedSince={editedSinceVersion} />
        <SkillAvailabilityChip availability={availability} />
      </div>

      <Sparkline values={stats.series} color={colour} />

      <div className="flex items-center gap-3 text-[12.5px]">
        <span>
          <b>{formatCount(stats.runs)}</b> <span className="text-[var(--text-2)]">runs</span>
        </span>
        <span>
          <b>{entry.associations.total}</b> <span className="text-[var(--text-2)]">linked</span>
        </span>
        <span className="text-[var(--text-2)]">
          {stats.avgDurationMs === null ? '—' : formatRunDuration(stats.avgDurationMs)}
        </span>
        <span
          className="ml-auto"
          style={{
            color: stats.successRate === null ? 'var(--text-3)' : isFailing(entry) ? 'var(--amber)' : 'var(--green)',
          }}
        >
          {stats.successRate === null ? '—' : `${stats.successRate.toFixed(0)}%`}
        </span>
        <SkillMenu entry={entry} actions={actions} />
      </div>
    </div>
  );
}
