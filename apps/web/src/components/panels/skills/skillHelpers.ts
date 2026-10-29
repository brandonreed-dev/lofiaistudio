import type {
  RuntimeStatus,
  Skill,
  SkillRun,
  SkillRunStatus,
  SkillRunTrigger,
  SkillVersion,
} from '@lofiaistudio/shared';
import { isStudioOperation, skillDiffersFromVersion, studioOperationRequirement } from '@lofiaistudio/shared';
import { formatCount, formatRunDuration, percentDelta } from '@/lib/formatMetrics';
import { toDateKey } from '@/lib/windowRange';
import type {
  SkillAssociations,
  SkillAttentionRow,
  SkillAvailability,
  SkillEntry,
  SkillFilters,
  SkillKpi,
  SkillRunStats,
  SkillSort,
  SkillStatusFilter,
} from './types';

/**
 * Every derivation the Skills panel renders, as pure functions.
 *
 * The panel's whole job is reporting what skills actually did and what is actually wired to
 * them, so the honesty rules live here rather than in JSX:
 *
 * - **A figure with no measurement is not zero.** A skill that has not run shows no success
 *   rate, an average over two of nine runs says so, and a workflow-trigger run records no
 *   duration at all (the nested run keeps its own).
 * - **Counts of *links* are real zeros.** "0 agents" means nothing references this skill,
 *   which is a fact — not a missing measurement.
 * - **Nothing reads the retired `usedBy`/`runs7d`/`avgLatency` fields.** They are
 *   unmaintained: the runs collection and the graph/agent lookups are the sources now.
 */

/** How many days of runs the panel loads and charts. */
export const RUN_WINDOW_DAYS = 7;

/** How many finished runs a success rate needs before "failing" means anything. */
export const FAILING_MIN_RUNS = 3;

/** The success rate (percent) below which a skill is flagged as failing. */
export const FAILING_RATE = 90;

// ── Runs ────────────────────────────────────────────────────────────────────

/**
 * One skill's figures over the window.
 *
 * `successRate` divides by *finished* runs, so a skip cannot flatter it — but skipped runs
 * stay in `runs`, so they cannot be hidden either. The average covers only the runs that
 * measured a duration and reports how many did, because a workflow trigger records none.
 */
export function skillRunStats(runs: SkillRun[], dayKeys: string[]): SkillRunStats {
  let completed = 0;
  let failed = 0;
  let skipped = 0;
  let measuredDurations = 0;
  let durationSum = 0;
  let lastRunAt: string | undefined;
  let lastRunStatus: SkillRunStatus | undefined;
  const triggers = new Set<SkillRunTrigger>();

  const series = dayKeys.map(() => 0);
  const index = new Map(dayKeys.map((key, position) => [key, position]));

  for (const run of runs) {
    if (run.status === 'completed') completed += 1;
    else if (run.status === 'failed') failed += 1;
    else if (run.status === 'skipped') skipped += 1;

    if (typeof run.durationMs === 'number') {
      measuredDurations += 1;
      durationSum += run.durationMs;
    }
    if (!lastRunAt || run.startedAt > lastRunAt) {
      lastRunAt = run.startedAt;
      lastRunStatus = run.status;
    }
    triggers.add(run.trigger);

    const bucket = index.get(toDateKey(run.startedAt));
    if (bucket !== undefined) series[bucket] = (series[bucket] ?? 0) + 1;
  }

  const finished = completed + failed;
  return {
    runs: runs.length,
    completed,
    failed,
    skipped,
    successRate: finished > 0 ? (completed / finished) * 100 : null,
    avgDurationMs: measuredDurations > 0 ? durationSum / measuredDurations : null,
    measuredDurations,
    series,
    triggers: [...triggers],
    ...(lastRunAt ? { lastRunAt } : {}),
    ...(lastRunStatus ? { lastRunStatus } : {}),
  };
}

/** The stats a skill with no recorded run has: zeros, and no rate or average. */
export function emptySkillRunStats(dayKeys: string[]): SkillRunStats {
  return skillRunStats([], dayKeys);
}

/** Per-skill stats for the whole window, keyed by skill id. */
export function statsForSkills(runs: SkillRun[], dayKeys: string[]): Map<string, SkillRunStats> {
  const grouped = new Map<string, SkillRun[]>();
  for (const run of runs) {
    const list = grouped.get(run.skillId);
    if (list) list.push(run);
    else grouped.set(run.skillId, [run]);
  }
  return new Map([...grouped].map(([skillId, list]) => [skillId, skillRunStats(list, dayKeys)]));
}

/** Runs for one skill, newest first. */
export function runsForSkill(runs: SkillRun[], skillId: string): SkillRun[] {
  return runs.filter((run) => run.skillId === skillId).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

// ── Associations ────────────────────────────────────────────────────────────

/**
 * The collections a skill can be referenced from.
 *
 * Every list is optional *in practice*, whatever the type says: a workflow created by the
 * quick-create drawer has no `nodes` at all, and an agent imported from JSON may have no
 * `skillIds`. Reading one of those directly is a crash in the middle of rendering — the
 * failure the Agents panel documents.
 */
export interface AssociationSources {
  agents: Array<{ id?: string; name?: string; skillIds?: string[] }>;
  workflows: Array<{ id?: string; name?: string; nodes?: GraphNode[] }>;
}

/** The shape both graph editors store; only `type` and `config.skillId` matter here. */
interface GraphNode {
  type?: string;
  config?: Record<string, unknown>;
}

/** True when a graph node references this skill. */
function referencesSkill(node: GraphNode | undefined, skillId: string): boolean {
  return node?.type === 'skill' && node.config?.skillId === skillId;
}

/**
 * What references a skill.
 *
 * This is what the retired `usedBy` field claimed to be and was not: it was written as
 * `Math.max(usedBy, 1)` by the workflow runner, so it read "1" for a skill twelve agents
 * named. Both halves here are real lookups, so a zero is a real zero.
 */
export function skillAssociations(skill: Skill, sources: AssociationSources): SkillAssociations {
  const agents = sources.agents.filter((agent) => (agent.skillIds ?? []).includes(skill.id));
  const workflows = sources.workflows.filter((workflow) =>
    (workflow.nodes ?? []).some((node) => referencesSkill(node, skill.id)),
  );

  return {
    agents: agents.length,
    agentNames: agents.map((agent) => agent.name ?? agent.id ?? 'Unnamed agent'),
    workflows: workflows.length,
    workflowNames: workflows.map((workflow) => workflow.name ?? workflow.id ?? 'Unnamed workflow'),
    total: agents.length + workflows.length,
  };
}

/** The associations a skill nothing references has. */
export const EMPTY_ASSOCIATIONS: SkillAssociations = {
  agents: 0,
  agentNames: [],
  workflows: 0,
  workflowNames: [],
  total: 0,
};

// ── Availability ────────────────────────────────────────────────────────────

/**
 * Why a skill cannot run right now, when it cannot.
 *
 * Three real causes, in order: a broken configuration (an HTTP skill with no endpoint, a
 * workflow skill with no linked workflow), then a declared `requires` whose runtime is absent
 * or offline. An **internal** skill is deliberately *not* unavailable: nothing is missing on
 * the user's side — this build simply has no executor for it, which the editor states and the
 * run log records as a skip. Folding that into "unavailable" would make the figure about the
 * app's own gap rather than about the user's setup.
 */
export function skillAvailability(skill: Skill, runtimes: RuntimeStatus[]): SkillAvailability {
  if (skill.executionType === 'http' && !skill.endpoint?.trim()) {
    return { unavailable: true, reason: 'No endpoint configured, so every run would fail.' };
  }
  if (skill.executionType === 'workflow' && !skill.workflowId?.trim()) {
    return { unavailable: true, reason: 'No workflow linked, so there is nothing to trigger.' };
  }

  /**
   * A studio skill's requirement comes from its **operation**, not from `requires`.
   *
   * `requires` names a runtime, and a studio operation is resolved through the adapter registry at
   * run time — so a runtime declaration on a studio row is ignored here rather than matched. What
   * this can check is that the operation exists at all: an unset or unknown one is a row whose
   * every run would fail. Whether its model or connection is present is the run's business, and
   * the failure it produces names it.
   */
  if (skill.executionType === 'studio') {
    if (!skill.operation || !isStudioOperation(skill.operation)) {
      return { unavailable: true, reason: 'No Studio operation picked, so there is nothing to run.' };
    }
    const requirement = studioOperationRequirement(skill.operation);
    return {
      unavailable: false,
      reason: requirement
        ? `Studio operation — needs ${requirement} at run time.`
        : 'Studio operation — nothing external required.',
    };
  }

  const requires = skill.requires?.trim();
  if (!requires) {
    return { unavailable: false, reason: 'No runtime requirement declared.' };
  }

  const runtime = runtimes.find((entry) => entry.type === requires);
  if (!runtime) {
    return { requires, unavailable: true, reason: `Needs ${requires}, which this Studio has no runtime for.` };
  }
  if (!runtime.connected) {
    return { requires, unavailable: true, reason: `Needs ${requires}, which is offline.` };
  }
  return { requires, unavailable: false, reason: `Ready — ${requires} is connected.` };
}

// ── Entries ─────────────────────────────────────────────────────────────────

export interface EntrySources {
  runs: SkillRun[];
  dayKeys: string[];
  associations: Map<string, SkillAssociations>;
  runtimes: RuntimeStatus[];
  versions: SkillVersion[];
  isStarred: (id: string) => boolean;
}

/** The newest published version per skill — derived from one read, so a row costs no request. */
export function latestVersionBySkill(versions: SkillVersion[]): Map<string, SkillVersion> {
  const latest = new Map<string, SkillVersion>();
  for (const version of versions) {
    const current = latest.get(version.skillId);
    if (!current || version.versionNumber > current.versionNumber) latest.set(version.skillId, version);
  }
  return latest;
}

/** One entry per skill: the stored record plus every figure the panel derives about it. */
export function skillEntries(skills: Skill[], sources: EntrySources): SkillEntry[] {
  const stats = statsForSkills(sources.runs, sources.dayKeys);
  const latestVersions = latestVersionBySkill(sources.versions);

  return skills.map((skill) => {
    const version = latestVersions.get(skill.id);
    return {
      skill,
      stats: stats.get(skill.id) ?? emptySkillRunStats(sources.dayKeys),
      associations: sources.associations.get(skill.id) ?? EMPTY_ASSOCIATIONS,
      availability: skillAvailability(skill, sources.runtimes),
      isStarred: sources.isStarred(skill.id),
      ...(version ? { version } : {}),
      // "Edited since" only means something once a version exists — an unpublished skill is
      // not "changed", it is simply unversioned.
      editedSinceVersion: version ? skillDiffersFromVersion(skill, version) : false,
    };
  });
}

// ── Tabs, filters and sort ──────────────────────────────────────────────────

/**
 * Whether a skill counts as "custom".
 *
 * A skill the Studio wrote by hand, or one imported from JSON. The two exclusions are the
 * ones the app itself creates: seeded rows, and the ComfyUI node classes the workflow
 * importer materialises. A row with **no** `source` counts as custom — it predates the field
 * and was almost certainly written by a person; the alternative is hiding every existing
 * skill from the tab.
 */
export function isCustomSkill(skill: Skill): boolean {
  return skill.source !== 'seed' && skill.source !== 'comfyui';
}

/** A skill with enough finished runs to judge, and a rate below the threshold. */
export function isFailing(entry: SkillEntry): boolean {
  const finished = entry.stats.completed + entry.stats.failed;
  return finished >= FAILING_MIN_RUNS && entry.stats.successRate !== null && entry.stats.successRate < FAILING_RATE;
}

/** Whether an entry matches the status filter. */
export function matchesStatusFilter(entry: SkillEntry, status: SkillStatusFilter): boolean {
  switch (status) {
    case 'unavailable':
      return entry.availability.unavailable;
    case 'never-run':
      return entry.stats.runs === 0;
    case 'disabled':
      return entry.skill.enabled === false;
    case 'failing':
      return isFailing(entry);
    default:
      return true;
  }
}

export interface SkillSearchPrefs {
  getTags: (id: string) => string[];
}

/** Apply the tab and the four filter axes. Pure, so the counts beside it cannot disagree. */
export function filterSkills(entries: SkillEntry[], filters: SkillFilters, prefs: SkillSearchPrefs): SkillEntry[] {
  const query = filters.search.trim().toLowerCase();
  return entries.filter((entry) => {
    if (filters.tab === 'custom' && !isCustomSkill(entry.skill)) return false;
    if (filters.category && entry.skill.category !== filters.category) return false;
    if (filters.execution && (entry.skill.executionType ?? 'internal') !== filters.execution) return false;
    if (filters.starredOnly && !entry.isStarred) return false;
    if (!matchesStatusFilter(entry, filters.status)) return false;
    if (!query) return true;
    // `?? ''` on every text field: a partial row must simply not match, rather than throwing
    // when the user types into the search box.
    const { skill } = entry;
    return (
      (skill.name ?? '').toLowerCase().includes(query) ||
      (skill.description ?? '').toLowerCase().includes(query) ||
      (skill.category ?? '').toLowerCase().includes(query) ||
      (skill.endpoint ?? '').toLowerCase().includes(query) ||
      prefs.getTags(skill.id).some((tag) => tag.includes(query))
    );
  });
}

/**
 * Sort the visible entries.
 *
 * A measurement-backed sort puts rows with **no** measurement last, whichever way the numbers
 * go: a skill that has never run is not the fastest skill in the list, and treating its
 * missing average as `0` would put it first.
 */
export function sortSkills(entries: SkillEntry[], sort: SkillSort): SkillEntry[] {
  const list = entries.slice();
  const byName = (a: SkillEntry, b: SkillEntry) => a.skill.name.localeCompare(b.skill.name);
  switch (sort) {
    case 'category':
      return list.sort((a, b) => a.skill.category.localeCompare(b.skill.category) || byName(a, b));
    case 'runs':
      return list.sort((a, b) => byMeasuredDesc(a.stats.runs, b.stats.runs) || byName(a, b));
    case 'latency':
      // Fastest first.
      return list.sort((a, b) => byMeasuredAsc(a.stats.avgDurationMs, b.stats.avgDurationMs) || byName(a, b));
    case 'success':
      return list.sort((a, b) => byMeasuredDesc(a.stats.successRate, b.stats.successRate) || byName(a, b));
    default:
      return list.sort(byName);
  }
}

/** Higher first, with `null` (no measurement) always last. */
function byMeasuredDesc(a: number | null, b: number | null): number {
  if (a === null) return b === null ? 0 : 1;
  if (b === null) return -1;
  return b - a;
}

/** Lower first, with `null` (no measurement) always last. */
function byMeasuredAsc(a: number | null, b: number | null): number {
  if (a === null) return b === null ? 0 : 1;
  if (b === null) return -1;
  return a - b;
}

// ── Options ─────────────────────────────────────────────────────────────────

/** How many skills are in each category, most-populated first. */
export function skillCategoryCounts(skills: Skill[]): Array<{ category: string; count: number }> {
  const counts = new Map<string, number>();
  for (const skill of skills) {
    const category = skill.category || 'Uncategorised';
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  return [...counts]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));
}

/** The categories the filter bar offers — the ones the data actually uses. */
export function skillCategoryOptions(skills: Skill[]): string[] {
  return skillCategoryCounts(skills).map((entry) => entry.category);
}

/** The execution types the filter bar offers — only those present. */
export function skillExecutionOptions(skills: Skill[]): string[] {
  return [...new Set(skills.map((skill) => skill.executionType ?? 'internal'))].sort();
}

/**
 * The status filters worth offering.
 *
 * A filter that can match nothing is a dead end (the Jobs panel's rule), so a status is only
 * listed when at least one skill is in it. `all` is always offered.
 */
export function skillStatusOptions(entries: SkillEntry[]): SkillStatusFilter[] {
  const candidates: SkillStatusFilter[] = ['unavailable', 'never-run', 'failing', 'disabled'];
  return ['all', ...candidates.filter((status) => entries.some((entry) => matchesStatusFilter(entry, status)))];
}

// ── Figures ─────────────────────────────────────────────────────────────────

export interface SkillKpiInput {
  skills: Skill[];
  entries: SkillEntry[];
  /** Runs inside the loaded window. */
  runs: SkillRun[];
  /** Runs in the equal-length window immediately before it, for the deltas. */
  previousRuns: SkillRun[];
}

/** The trigger mix, as a caption. Real, because the trigger is recorded on every run. */
const TRIGGER_NOUN: Record<SkillRunTrigger, string> = {
  panel: 'panel runs',
  workflow: 'workflow runs',
  agent: 'agent calls',
};

function triggerDetail(runs: SkillRun[]): string {
  if (runs.length === 0) return 'nothing ran in this window';
  const counts = new Map<SkillRunTrigger, number>();
  for (const run of runs) counts.set(run.trigger, (counts.get(run.trigger) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([trigger, count]) => `${count} ${TRIGGER_NOUN[trigger]}`)
    .join(' · ');
}

/** Why the unavailable skills cannot run, grouped so the caption is not a list of names. */
function unavailableDetail(entries: SkillEntry[]): string {
  if (entries.length === 0) return 'every skill has what it needs';
  const byRuntime = new Map<string, number>();
  let misconfigured = 0;
  for (const entry of entries) {
    const requires = entry.availability.requires;
    if (requires) byRuntime.set(requires, (byRuntime.get(requires) ?? 0) + 1);
    else misconfigured += 1;
  }
  const parts = [...byRuntime].sort((a, b) => b[1] - a[1]).map(([runtime, count]) => `${count} need ${runtime}`);
  if (misconfigured > 0) parts.push(`${misconfigured} misconfigured`);
  return parts.join(' · ');
}

/**
 * The six figures above the list.
 *
 * Every one is measured: the mock's cards re-based onto recorded runs, each with a caption
 * saying what it covers. A card whose figure has no measurement shows `—` rather than a zero,
 * and the two that can carry a delta do — a success *rate* changes in points, which is what
 * the Agents panel does too.
 */
export function skillKpis(input: SkillKpiInput): SkillKpi[] {
  const { skills, entries, runs, previousRuns } = input;
  const stats = skillRunStats(runs, []);
  const previousStats = skillRunStats(previousRuns, []);
  const unavailable = entries.filter((entry) => entry.availability.unavailable);
  const idle = entries.filter((entry) => entry.stats.runs === 0);
  const enabled = entries.filter((entry) => entry.skill.enabled).length;

  return [
    {
      key: 'installed',
      label: 'Installed skills',
      value: String(skills.length),
      detail: `${enabled} enabled · ${skills.length - enabled} disabled`,
      delta: null,
      tone: 'accent',
    },
    {
      key: 'runs',
      label: 'Runs · 7 days',
      value: formatCount(stats.runs),
      detail: triggerDetail(runs),
      delta: percentDelta(stats.runs, previousStats.runs),
      tone: 'cyan',
    },
    {
      key: 'quality',
      label: 'Success rate',
      value: stats.successRate === null ? '—' : `${stats.successRate.toFixed(1)}%`,
      detail:
        stats.successRate === null
          ? 'nothing finished in this window'
          : `${stats.completed} completed · ${stats.failed} failed${stats.skipped > 0 ? ` · ${stats.skipped} skipped` : ''}`,
      delta:
        stats.successRate === null || previousStats.successRate === null
          ? null
          : stats.successRate - previousStats.successRate,
      tone: 'green',
    },
    {
      key: 'latency',
      label: 'Avg latency',
      value: stats.avgDurationMs === null ? '—' : formatRunDuration(stats.avgDurationMs),
      detail:
        stats.measuredDurations === 0
          ? 'no run measured a duration'
          : `measured ${stats.measuredDurations} of ${stats.runs} runs`,
      delta: null,
      tone: 'amber',
    },
    {
      key: 'unavailable',
      label: 'Unavailable now',
      value: String(unavailable.length),
      detail: unavailableDetail(unavailable),
      delta: null,
      tone: 'red',
    },
    {
      key: 'never-run',
      label: 'Not run this window',
      value: String(idle.length),
      detail: 'no recorded run in the last 7 days',
      delta: null,
      tone: 'purple',
    },
  ];
}

/** The first two names plus a count, so a caption stays one line. */
function nameSummary(names: string[]): string {
  const first = names.slice(0, 2).join(', ');
  const rest = names.length - 2;
  return rest > 0 ? `${first} +${rest} more` : first;
}

/**
 * The "needs attention" rows.
 *
 * Every row is derived from a real signal and every row's action is real: an unavailable skill
 * opens the Servers page (where the runtime can actually be started) and the others open the
 * skill itself. A row with nothing to do is not produced — the Jobs panel's "a filter that can
 * match nothing is a dead end" rule, applied to a card.
 */
export function skillAttentionRows(entries: SkillEntry[]): SkillAttentionRow[] {
  const rows: SkillAttentionRow[] = [];

  const unavailable = entries.filter((entry) => entry.availability.unavailable);
  if (unavailable.length > 0) {
    const needsRuntime = unavailable.some((entry) => entry.availability.requires);
    rows.push({
      id: 'unavailable',
      kind: 'unavailable',
      tone: 'err',
      title: `${unavailable.length} skill${unavailable.length === 1 ? '' : 's'} cannot run`,
      detail: `${unavailableDetail(unavailable)} — ${nameSummary(unavailable.map((entry) => entry.skill.name))}`,
      action: needsRuntime ? { label: 'Open Servers' } : { label: 'Review', skillId: unavailable[0]!.skill.id },
    });
  }

  const failing = entries.filter(isFailing).sort((a, b) => (a.stats.successRate ?? 100) - (b.stats.successRate ?? 100));
  if (failing.length > 0) {
    const worst = failing[0]!;
    rows.push({
      id: 'failing',
      kind: 'failing',
      tone: 'warn',
      title: `${failing.length} skill${failing.length === 1 ? '' : 's'} below ${FAILING_RATE}% success`,
      detail: `Worst: ${worst.skill.name} at ${worst.stats.successRate?.toFixed(0)}% over ${
        worst.stats.completed + worst.stats.failed
      } finished runs`,
      action: { label: 'Inspect', skillId: worst.skill.id },
    });
  }

  const disabled = entries.filter((entry) => entry.skill.enabled === false);
  if (disabled.length > 0) {
    rows.push({
      id: 'disabled',
      kind: 'disabled',
      tone: 'muted',
      title: `${disabled.length} disabled`,
      detail: `${nameSummary(disabled.map((entry) => entry.skill.name))} — installed, but nothing can run them`,
      action: { label: 'Inspect', skillId: disabled[0]!.skill.id },
    });
  }

  const idle = entries.filter((entry) => entry.stats.runs === 0);
  if (idle.length > 0) {
    rows.push({
      id: 'idle',
      kind: 'never-run',
      tone: 'accent',
      title: `${idle.length} not run this window`,
      detail: `${nameSummary(idle.map((entry) => entry.skill.name))} — nothing called them in 7 days`,
      action: { label: 'Inspect', skillId: idle[0]!.skill.id },
    });
  }

  return rows;
}

/** The most-used skills, for the bar list beside the attention card. */
export function mostUsedSkills(entries: SkillEntry[], limit = 5): SkillEntry[] {
  return entries
    .filter((entry) => entry.stats.runs > 0)
    .sort((a, b) => b.stats.runs - a.stats.runs || a.skill.name.localeCompare(b.skill.name))
    .slice(0, limit);
}

/**
 * What deleting a skill actually does, for the confirmation.
 *
 * Spelled out because none of it cascades: the agents and workflows that reference it are left
 * pointing at an id that no longer resolves, and its runs and versions go with it. The panel this
 * replaces said only "this cannot be undone", which leaves the reader to guess about the rest.
 */
export function skillDeleteImpact(entry: SkillEntry): string {
  const { associations, stats, version } = entry;
  const clauses: string[] = [];

  const references: string[] = [];
  if (associations.agents > 0) references.push(`${associations.agents} agent${associations.agents === 1 ? '' : 's'}`);
  if (associations.workflows > 0) {
    references.push(`${associations.workflows} workflow${associations.workflows === 1 ? '' : 's'}`);
  }
  if (references.length > 0) {
    clauses.push(`${references.join(' and ')} still reference it, and those references are left pointing at nothing`);
  } else {
    clauses.push('Nothing references it');
  }

  if (stats.runs > 0) {
    clauses.push(`its ${stats.runs} recorded run${stats.runs === 1 ? '' : 's'} in this window go with it`);
  }
  if (version) {
    clauses.push(`its ${version.versionNumber} published version${version.versionNumber === 1 ? '' : 's'} are deleted`);
  }

  return `${clauses.join('. ')}. This cannot be undone.`;
}
