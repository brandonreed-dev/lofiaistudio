import { Play, Server } from 'lucide-react';
import type { Skill } from '@lofiaistudio/shared';
import { Sparkline } from '@/components/ui/metrics';
import { formatCount, formatRunDuration } from '@/lib/formatMetrics';
import type { SkillEntry } from '../../types';
import { categoryColour, SKILL_EXECUTION_META } from '../../skillCatalog';
import { SkillAvailabilityChip, SkillCategoryChip, SkillExecutionChip, SkillVersionChip } from '../shared/SkillBadges';

/**
 * The Overview tab: what this skill actually did.
 *
 * Every figure comes from the recorded runs and from real lookups, so a skill that has not run shows
 * `—` and a caption rather than a zero — and the "Used by" chips are the agents and workflows that
 * genuinely reference it, not the retired `usedBy` counter.
 */
export function SkillOverviewTab({
  skill,
  entry,
  onRun,
  onOpenServers,
  busy,
}: {
  skill: Skill;
  entry?: SkillEntry | undefined;
  onRun: () => void;
  onOpenServers: () => void;
  busy: boolean;
}) {
  const stats = entry?.stats;
  const associations = entry?.associations;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <SkillCategoryChip category={skill.category} />
        <SkillExecutionChip executionType={skill.executionType} />
        <SkillVersionChip version={entry?.version} editedSince={entry?.editedSinceVersion ?? false} />
        {entry && <SkillAvailabilityChip availability={entry.availability} />}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MiniStat label="Runs · 7 days" value={stats ? formatCount(stats.runs) : '—'} />
        <MiniStat
          label="Success"
          value={stats?.successRate === null || !stats ? '—' : `${stats.successRate.toFixed(1)}%`}
          hint={
            stats && stats.completed + stats.failed > 0
              ? `${stats.completed} of ${stats.completed + stats.failed} finished`
              : 'nothing finished yet'
          }
        />
        <MiniStat
          label="Avg latency"
          value={stats?.avgDurationMs === null || !stats ? '—' : formatRunDuration(stats.avgDurationMs)}
          hint={
            stats && stats.measuredDurations > 0
              ? `measured ${stats.measuredDurations} of ${stats.runs}`
              : 'not measured'
          }
        />
        <MiniStat label="Linked" value={String(associations?.total ?? 0)} hint="agents + workflows" />
      </div>

      {entry?.availability.unavailable && (
        <div className="flex flex-wrap items-center gap-2.5 rounded-[10px] border border-[rgba(229,72,77,0.35)] bg-[rgba(229,72,77,0.08)] px-3.5 py-2.5">
          <span className="rounded-xl bg-[rgba(229,72,77,0.15)] px-2 py-0.5 text-[11px] font-semibold text-[var(--red)]">
            unavailable
          </span>
          <span className="flex-1 text-[13px]">{entry.availability.reason}</span>
          {entry.availability.requires && (
            <button
              type="button"
              onClick={onOpenServers}
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5"
            >
              <Server />
              Open Servers
            </button>
          )}
        </div>
      )}

      {stats && (
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] p-3.5">
          <div className="mb-2 text-[12px] text-[var(--text-2)]">Runs per day · last 7 days</div>
          <Sparkline values={stats.series} color={categoryColour(skill.category)} />
        </div>
      )}

      <div>
        <div className="mb-1 text-xs font-semibold text-[var(--text-1)]">Description</div>
        <div className="text-[13px] text-[var(--text-2)]">{skill.description || 'No description yet.'}</div>
      </div>

      <div>
        <div className="mb-1 text-xs font-semibold text-[var(--text-1)]">Used by</div>
        {associations && associations.total > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {associations.agentNames.map((name) => (
              <span
                key={`agent-${name}`}
                className="rounded-xl border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11.5px]"
              >
                🤖 {name}
              </span>
            ))}
            {associations.workflowNames.map((name) => (
              <span
                key={`workflow-${name}`}
                className="rounded-xl border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11.5px]"
              >
                🔀 {name}
              </span>
            ))}
          </div>
        ) : (
          <div className="text-[13px] text-[var(--text-2)]">
            Nothing references this skill yet — grant it to an agent or use it in a workflow.
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onRun}
          disabled={busy || !skill.enabled}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50 [&>svg]:h-4 [&>svg]:w-4"
        >
          <Play />
          Test run
        </button>
        <span className="text-[12px] text-[var(--text-2)]">
          {SKILL_EXECUTION_META[skill.executionType ?? 'internal'].hint}
        </span>
      </div>

      {skill.cost && (
        <div className="text-[12px] text-[var(--text-3)]">
          Declared cost note: <b>{skill.cost}</b> — declared, not measured.
        </div>
      )}
    </div>
  );
}

function MiniStat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] p-3">
      <div className="text-[12px] text-[var(--text-2)]">{label}</div>
      <div className="text-[19px] font-bold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-[var(--text-3)]">{hint}</div>}
    </div>
  );
}
