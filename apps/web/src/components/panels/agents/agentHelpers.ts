import type { Agent, AgentRun, AgentRunStatus, AgentStatus, Skill, Task, TaskSchedule } from '@lofiaistudio/shared';
import type { AgentAssociations, AgentFilters, AgentKpi, AgentRunStats, AgentSort, WorkingAgent } from './types';
import { AGENT_STATUS_ORDER } from './agentCatalog';

/**
 * Every derivation the Agents panel renders, as pure functions.
 *
 * The panel's whole job is reporting what agents actually did and what they are
 * actually wired to, so the honesty rules live here rather than in JSX:
 *
 * - **A figure with no measurement is not zero.** An agent that has never run shows
 *   no success rate, and an average over two of nine runs says so.
 * - **Counts of *links* are real zeros.** "0 schedules" means nothing names this
 *   agent, which is a fact, not a missing measurement.
 * - **Nothing is inferred from `runCount`.** It is a stored number nothing ever
 *   maintained; the run collection is the only source of work figures.
 */

// ── Ranges ──────────────────────────────────────────────────────────────────

/** How many days of runs the panel loads and charts. */
export const RUN_WINDOW_DAYS = 7;

/** Local calendar day (`YYYY-MM-DD`). Local, because the chart is drawn in days. */
export function toDateKey(value: Date | string): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** The `days` local day keys ending today, oldest first. */
export function windowDayKeys(now: Date = new Date(), days = RUN_WINDOW_DAYS): string[] {
  const keys: string[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const day = new Date(now);
    day.setDate(day.getDate() - offset);
    keys.push(toDateKey(day));
  }
  return keys;
}

/** The instant the loaded window starts — the `from` the runs query sends. */
export function runWindowStart(now: Date = new Date(), days = RUN_WINDOW_DAYS): string {
  const start = new Date(now);
  start.setDate(start.getDate() - (days - 1));
  start.setHours(0, 0, 0, 0);
  return start.toISOString();
}

// ── Formatting ──────────────────────────────────────────────────────────────

/** `0.8s` / `12s` / `4m 12s`, for a measured run duration. */
export function formatRunDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

/** Compact count (`1.2k`, `3.4M`), matching the Dashboard's formatting. */
export function formatCount(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(Math.round(value));
}

/** A percentage change, or `null` when the previous window has no baseline. */
export function percentDelta(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

// ── Roster ──────────────────────────────────────────────────────────────────

/** How many agents are in each status tab, plus the total. */
export function agentCounts(agents: Agent[]): Record<'all' | AgentStatus, number> {
  const counts: Record<'all' | AgentStatus, number> = { all: agents.length, active: 0, busy: 0, idle: 0, disabled: 0 };
  for (const agent of agents) {
    // A row whose status is missing or outside the union is counted in the total but in
    // no tab: `counts[undefined] += 1` would write a `NaN` key and the tab strip would
    // then show a count for a status that does not exist.
    if (agent.status in counts) counts[agent.status] += 1;
  }
  return counts;
}

/** The status tabs with their counts, in display order. */
export function agentStatusTabs(agents: Agent[]): Array<{ value: 'all' | AgentStatus; count: number }> {
  const counts = agentCounts(agents);
  return AGENT_STATUS_ORDER.map((value) => ({ value, count: counts[value] }));
}

/** The real projects this roster names — the filter's options. */
export function agentProjects(agents: Agent[]): string[] {
  return [...new Set(agents.map((agent) => agent.project).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export interface AgentSearchPrefs {
  isStarred: (id: string) => boolean;
  getTags: (id: string) => string[];
}

/** Apply the four filter axes. Pure, so the counts beside it cannot disagree. */
export function filterAgents(agents: Agent[], filters: AgentFilters, prefs: AgentSearchPrefs): Agent[] {
  const query = filters.search.trim().toLowerCase();
  return agents.filter((agent) => {
    if (filters.status !== 'all' && agent.status !== filters.status) return false;
    if (filters.project && agent.project !== filters.project) return false;
    if (filters.starredOnly && !prefs.isStarred(agent.id)) return false;
    if (!query) return true;
    // `?? ''` on every text field: a partial row must simply not match, rather than
    // throwing when the user types into the search box.
    return (
      (agent.name ?? '').toLowerCase().includes(query) ||
      (agent.role ?? '').toLowerCase().includes(query) ||
      (agent.model ?? '').toLowerCase().includes(query) ||
      (agent.systemPrompt ?? '').toLowerCase().includes(query) ||
      prefs.getTags(agent.id).some((tag) => tag.includes(query))
    );
  });
}

/**
 * Sort the visible roster.
 *
 * `recent` uses the newest recorded run and falls back to `updatedAt`, so an agent
 * that has never run is ordered by when it was last configured rather than dumped at
 * the bottom as "never".
 */
export function sortAgents(agents: Agent[], sort: AgentSort): Agent[] {
  const list = agents.slice();
  switch (sort) {
    case 'model':
      return list.sort((a, b) => a.model.localeCompare(b.model) || a.name.localeCompare(b.name));
    case 'status':
      return list.sort((a, b) => a.status.localeCompare(b.status) || a.name.localeCompare(b.name));
    case 'recent':
      return list.sort((a, b) => {
        // `?? ''`: a row with neither stamp sorts last instead of throwing.
        const left = a.lastRunAt ?? a.updatedAt ?? '';
        const right = b.lastRunAt ?? b.updatedAt ?? '';
        return right.localeCompare(left) || a.name.localeCompare(b.name);
      });
    default:
      return list.sort((a, b) => a.name.localeCompare(b.name));
  }
}

/** When an agent was last active, for the card footer. */
export function lastActiveAt(agent: Agent): string {
  return agent.lastRunAt ?? agent.updatedAt;
}

// ── Runs ────────────────────────────────────────────────────────────────────

/** Runs that started inside the loaded window. */
export function runsSince(runs: AgentRun[], from: string): AgentRun[] {
  return runs.filter((run) => run.startedAt >= from);
}

/** One agent's runs, newest first. */
export function runsForAgent(runs: AgentRun[], agentId: string): AgentRun[] {
  return runs.filter((run) => run.agentId === agentId).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/**
 * One agent's figures over the window.
 *
 * `successRate` divides by *finished* runs, so a cancellation cannot flatter it —
 * but cancelled runs stay in `runs`, so they cannot be hidden either. The average
 * covers only the runs that measured a duration, and reports how many did.
 */
export function runStats(runs: AgentRun[], dayKeys: string[]): AgentRunStats {
  let completed = 0;
  let failed = 0;
  let cancelled = 0;
  let measuredDurations = 0;
  let durationSum = 0;
  let tokens = 0;
  let tokensMeasured = 0;
  let lastRunAt: string | undefined;
  let lastRunStatus: AgentRunStatus | undefined;

  const series = dayKeys.map(() => 0);
  const index = new Map(dayKeys.map((key, position) => [key, position]));

  for (const run of runs) {
    if (run.status === 'completed') completed += 1;
    else if (run.status === 'failed') failed += 1;
    else if (run.status === 'cancelled') cancelled += 1;

    if (typeof run.durationMs === 'number') {
      measuredDurations += 1;
      durationSum += run.durationMs;
    }
    const reported = run.tokens?.completion;
    if (typeof reported === 'number') {
      tokensMeasured += 1;
      tokens += reported;
    }
    if (!lastRunAt || run.startedAt > lastRunAt) {
      lastRunAt = run.startedAt;
      lastRunStatus = run.status;
    }

    const bucket = index.get(toDateKey(run.startedAt));
    if (bucket !== undefined) series[bucket] = (series[bucket] ?? 0) + 1;
  }

  const finished = completed + failed;
  return {
    runs: runs.length,
    completed,
    failed,
    cancelled,
    successRate: finished > 0 ? (completed / finished) * 100 : null,
    avgDurationMs: measuredDurations > 0 ? durationSum / measuredDurations : null,
    measuredDurations,
    tokens,
    tokensMeasured,
    series,
    ...(lastRunAt ? { lastRunAt } : {}),
    ...(lastRunStatus ? { lastRunStatus } : {}),
  };
}

/** Per-agent stats for the whole window, keyed by agent id. */
export function statsForAgents(runs: AgentRun[], dayKeys: string[]): Map<string, AgentRunStats> {
  const grouped = new Map<string, AgentRun[]>();
  for (const run of runs) {
    const list = grouped.get(run.agentId);
    if (list) list.push(run);
    else grouped.set(run.agentId, [run]);
  }
  return new Map([...grouped].map(([agentId, list]) => [agentId, runStats(list, dayKeys)]));
}

/**
 * The runs in flight right now.
 *
 * A `running` row is the only honest "working now" signal this build has: it is
 * written when the work starts and closed when it ends, so a row that is still open
 * means something is still happening. `rounds` is the tool loop's real step count,
 * and is absent for a single-shot run.
 */
export function workingAgents(runs: AgentRun[], agents: Agent[]): WorkingAgent[] {
  const names = new Map(agents.map((agent) => [agent.id, agent.name]));
  return runs
    .filter((run) => run.status === 'running')
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .map((run) => ({
      runId: run.id,
      agentId: run.agentId,
      name: names.get(run.agentId) ?? run.agentId,
      label: run.label,
      modelId: run.modelId,
      startedAt: run.startedAt,
      trigger: run.trigger,
      ...(typeof run.rounds === 'number' ? { rounds: run.rounds } : {}),
    }));
}

/** Elapsed seconds since a run started, for the live clock on a working row. */
export function elapsedSeconds(startedAt: string, now: number = Date.now()): number {
  const started = Date.parse(startedAt);
  if (!Number.isFinite(started)) return 0;
  return Math.max(0, Math.round((now - started) / 1000));
}

// ── Associations ────────────────────────────────────────────────────────────

/**
 * The collections an agent can be wired to.
 *
 * `rooms` is passed as plain data rather than read from the group-chat store, so
 * this module stays pure and testable with fixtures.
 *
 * Every list here is optional *in practice*, whatever the type says: a project
 * created by the quick-create drawer has no `nodes` at all (the Projects panel
 * already reads it as `project.nodes ?? []`), a group room persisted by an older
 * build may have no `agentIds`, and an agent imported from JSON may have no
 * `skillIds`. Reading one of those directly is a crash in the middle of rendering,
 * which is exactly how this panel broke.
 */
export interface AssociationSources {
  tasks: Task[];
  schedules: TaskSchedule[];
  channels: Array<{ agentIds?: string[] }>;
  workflows: Array<{ nodes?: GraphNode[] }>;
  projects: Array<{ nodes?: GraphNode[] }>;
  skills: Skill[];
  rooms: Array<{ agentIds?: string[] }>;
}

/** The shape both graph editors store; only `type` and `config.agentId` matter here. */
interface GraphNode {
  type?: string;
  config?: Record<string, unknown>;
}

/**
 * True when a graph node references this agent.
 *
 * Both editors store the reference in `config.agentId`. Defensive about the node
 * itself as well as the list: a malformed entry must not take the panel down.
 */
function referencesAgent(node: GraphNode | undefined, agentId: string): boolean {
  return node?.type === 'agent.ref' && node.config?.agentId === agentId;
}

/**
 * What an agent is actually wired to.
 *
 * Every field is a lookup over real rows — there is no "tools" or "triggers" field on
 * an agent to read, so the panel shows the wiring instead of a set of switches that
 * would not do anything. A zero here is a real zero: nothing references the agent.
 */
export function agentAssociations(agent: Agent, sources: AssociationSources): AgentAssociations {
  const cards = sources.tasks.filter((task) => task.assigneeId === agent.id);
  const schedules = sources.schedules.filter((schedule) => schedule.agentId === agent.id);
  const enabledSchedules = schedules.filter((schedule) => schedule.enabled);
  const nextRunAt = enabledSchedules
    .map((schedule) => schedule.nextRunAt)
    .filter((value): value is string => Boolean(value))
    .sort()[0];
  const skillIds = agent.skillIds ?? [];
  const attachedSkills = skillIds
    .map((id) => sources.skills.find((skill) => skill.id === id))
    .filter((skill): skill is Skill => Boolean(skill));

  return {
    cards: cards.length,
    cardsDone: cards.filter((card) => card.status === 'done').length,
    schedules: schedules.length,
    schedulesEnabled: enabledSchedules.length,
    ...(nextRunAt ? { nextRunAt } : {}),
    channels: sources.channels.filter((channel) => (channel.agentIds ?? []).includes(agent.id)).length,
    rooms: sources.rooms.filter((room) => (room.agentIds ?? []).includes(agent.id)).length,
    workflows: sources.workflows.filter((workflow) =>
      (workflow.nodes ?? []).some((node) => referencesAgent(node, agent.id)),
    ).length,
    projects: sources.projects.filter((project) =>
      (project.nodes ?? []).some((node) => referencesAgent(node, agent.id)),
    ).length,
    // The agent's real tool set: the runner builds tools from the skills it may use,
    // so their categories are what it can actually do.
    skillCategories: [...new Set(attachedSkills.map((skill) => skill.category))].sort(),
    skills: skillIds.length,
    attachedWorkflows: (agent.workflowIds ?? []).length,
  };
}

/** The association map for a whole roster, keyed by agent id. */
export function associationsFor(agents: Agent[], sources: AssociationSources): Map<string, AgentAssociations> {
  return new Map(agents.map((agent) => [agent.id, agentAssociations(agent, sources)]));
}

// ── Scheduled runs (the chart's second view) ────────────────────────────────

export interface ScheduledDay {
  date: string;
  total: number;
  perAgent: Array<{ agentId: string; name: string; color: string; count: number }>;
}

/**
 * Upcoming scheduled runs per day, for the next `dayKeys.length` days.
 *
 * Uses the same rule the Calendar's overlay does: only an **enabled** schedule with a
 * computed `nextRunAt` counts, because a disabled one, or one whose next run has not
 * been calculated, will not fire. An agent with nothing scheduled is absent rather
 * than drawn as zero — an empty bar and a missing bar mean different things.
 */
export function scheduledRunsByDay(schedules: TaskSchedule[], agents: Agent[], dayKeys: string[]): ScheduledDay[] {
  const byId = new Map(agents.map((agent) => [agent.id, agent]));
  const days = dayKeys.map((date) => ({ date, total: 0, perAgent: [] as ScheduledDay['perAgent'] }));
  const index = new Map(dayKeys.map((key, position) => [key, position]));

  for (const schedule of schedules) {
    if (!schedule.enabled || !schedule.agentId || !schedule.nextRunAt) continue;
    const at = new Date(schedule.nextRunAt);
    if (Number.isNaN(at.getTime())) continue;
    const position = index.get(toDateKey(at));
    if (position === undefined) continue;

    const day = days[position]!;
    const agent = byId.get(schedule.agentId);
    const entry = day.perAgent.find((candidate) => candidate.agentId === schedule.agentId);
    if (entry) entry.count += 1;
    else
      day.perAgent.push({
        agentId: schedule.agentId,
        name: agent?.name ?? schedule.agentId,
        color: agent?.colorA ?? 'var(--text-3)',
        count: 1,
      });
    day.total += 1;
  }

  return days;
}

// ── KPIs ────────────────────────────────────────────────────────────────────

export interface AgentKpiInput {
  agents: Agent[];
  /** Runs in the loaded window, every agent. */
  runs: AgentRun[];
  /** Runs in the equal-length window immediately before it, for the deltas. */
  previousRuns: AgentRun[];
  schedules: TaskSchedule[];
  /** Runs in flight right now. */
  working: number;
}

/**
 * The five figures above the roster.
 *
 * Three are the mock's, re-based onto measurements that exist: "tasks completed" is
 * recorded runs, "success rate · avg time" excludes cancellations from the rate and
 * reports how much of the average was measured, and "tokens used" sums reported
 * completion counts with its coverage. The mock's `≈ $X saved` multiplier is gone —
 * local inference records no cost, so it could only be invented.
 */
export function agentKpis(input: AgentKpiInput): AgentKpi[] {
  const { agents, runs, previousRuns, schedules, working } = input;
  const online = agents.filter((agent) => agent.status !== 'disabled');
  const busy = agents.filter((agent) => agent.status === 'busy');
  const stats = runStats(runs, []);
  const previousStats = runStats(previousRuns, []);
  const agentSchedules = schedules.filter((schedule) => schedule.agentId);
  const enabledSchedules = agentSchedules.filter((schedule) => schedule.enabled);
  const nextRunAt = enabledSchedules
    .map((schedule) => schedule.nextRunAt)
    .filter((value): value is string => Boolean(value))
    .sort()[0];

  const coverage =
    stats.measuredDurations === stats.runs ? '' : `measured ${stats.measuredDurations} of ${stats.runs} · `;
  const rateDetail =
    stats.successRate === null
      ? 'nothing finished in this window'
      : `${coverage}${stats.avgDurationMs === null ? '— avg' : `${formatRunDuration(stats.avgDurationMs)} avg`}`;

  return [
    {
      key: 'online',
      label: 'Agents online',
      value: `${online.length} / ${agents.length}`,
      detail: working > 0 ? `${working} running now` : busy.length > 0 ? `${busy.length} busy` : 'none busy',
      delta: null,
      tone: 'accent',
    },
    {
      key: 'tasks',
      label: 'Agent tasks',
      value: formatCount(stats.runs),
      detail: `${stats.completed} completed · ${stats.failed} failed${
        stats.cancelled > 0 ? ` · ${stats.cancelled} cancelled` : ''
      }`,
      delta: percentDelta(stats.runs, previousStats.runs),
      tone: 'cyan',
    },
    {
      key: 'quality',
      label: 'Success rate',
      value: stats.successRate === null ? '—' : `${stats.successRate.toFixed(1)}%`,
      detail: rateDetail,
      delta:
        stats.successRate === null || previousStats.successRate === null
          ? null
          : stats.successRate - previousStats.successRate,
      tone: 'green',
    },
    {
      key: 'tokens',
      label: 'Tokens used',
      value: stats.tokensMeasured > 0 ? formatCount(stats.tokens) : '—',
      detail:
        stats.tokensMeasured > 0
          ? `reported by ${stats.tokensMeasured} of ${stats.runs} runs`
          : 'no runtime reported token counts',
      delta: null,
      tone: 'amber',
    },
    {
      key: 'scheduled',
      label: 'Scheduled runs',
      value: String(enabledSchedules.length),
      detail:
        agentSchedules.length === 0
          ? 'no agent is on a schedule'
          : enabledSchedules.length < agentSchedules.length
            ? `${agentSchedules.length - enabledSchedules.length} paused`
            : nextRunAt
              ? `next ${new Date(nextRunAt).toLocaleString()}`
              : 'no next run computed',
      delta: null,
      tone: 'pink',
    },
  ];
}

// ── Actions ─────────────────────────────────────────────────────────────────

/**
 * A copy of an agent, ready to create.
 *
 * `runCount` is reset because it is a stored counter nothing maintains, and `id` and
 * the timestamps are dropped so the server assigns them. The copy starts `idle`: it
 * has never run, whatever the original's status was.
 */
export function duplicateAgentPayload(agent: Agent): Partial<Agent> {
  return {
    name: `${agent.name} copy`,
    role: agent.role,
    model: agent.model,
    systemPrompt: agent.systemPrompt,
    status: 'idle',
    project: agent.project,
    avatar: agent.avatar,
    colorA: agent.colorA,
    colorB: agent.colorB,
    skillIds: [...(agent.skillIds ?? [])],
    workflowIds: [...(agent.workflowIds ?? [])],
    runCount: 0,
    capabilities: { ...agent.capabilities },
    ...(agent.avatarImageUrl ? { avatarImageUrl: agent.avatarImageUrl } : {}),
    ...(agent.ttsModel ? { ttsModel: agent.ttsModel } : {}),
    ...(agent.sttModel ? { sttModel: agent.sttModel } : {}),
    ...(agent.voiceModel ? { voiceModel: agent.voiceModel } : {}),
    ...(agent.greeting ? { greeting: agent.greeting } : {}),
  };
}

/**
 * What deleting this agent actually does.
 *
 * The mock said "its memory, triggers and run history will be removed", which was
 * never true — nothing cascades. The confirm spells out what stays behind instead, so
 * nobody deletes an agent expecting its schedules to go with it.
 */
/**
 * The associations of an agent nothing references.
 *
 * Used when the map has no entry yet — the associations hook reads several collections
 * that may still be loading — so a card (or the editor's footer) renders zeros rather than
 * crashing. Zeros are the honest reading there too: no lookup has found a reference yet.
 */
export const EMPTY_ASSOCIATIONS: AgentAssociations = {
  cards: 0,
  cardsDone: 0,
  schedules: 0,
  schedulesEnabled: 0,
  channels: 0,
  rooms: 0,
  workflows: 0,
  projects: 0,
  skillCategories: [],
  skills: 0,
  attachedWorkflows: 0,
};

export function deleteImpact(agent: Agent, associations: AgentAssociations): string {
  const references: string[] = [];
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
  if (associations.schedules > 0) references.push(plural(associations.schedules, 'schedule'));
  if (associations.channels > 0) references.push(plural(associations.channels, 'channel'));
  if (associations.rooms > 0) references.push(plural(associations.rooms, 'room'));
  if (associations.workflows > 0) references.push(plural(associations.workflows, 'workflow'));
  if (associations.cards > 0) references.push(plural(associations.cards, 'board card'));

  const base = `"${agent.name}" and its configuration will be removed. Its recorded runs stay in the activity log.`;
  if (references.length === 0) return `${base}\n\nNothing references it.`;
  return `${base}\n\nStill pointing at it, and not changed by this: ${references.join(', ')}.`;
}

/** Human label for a run's outcome (`completed` reads as "success"). */
export function runStatusLabel(status: AgentRun['status']): string {
  return status === 'completed' ? 'success' : status;
}

/** Human label for what woke the agent up. */
export function runTriggerLabel(trigger: AgentRun['trigger']): string {
  switch (trigger) {
    case 'chat':
      return 'chat';
    case 'channel':
      return 'channel';
    case 'room':
      return 'group room';
    case 'schedule':
      return 'schedule';
    default:
      return 'manual';
  }
}
