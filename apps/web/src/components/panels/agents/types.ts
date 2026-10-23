import type { AgentStatus, AgentRunStatus, AgentRunTrigger } from '@lofiaistudio/shared';

/** How the roster is laid out. Persisted; the filters below are not. */
export type AgentViewMode = 'list' | 'grid';

/** Status tab: `all`, or one stored status (no merging of active and busy). */
export type AgentStatusFilter = 'all' | AgentStatus;

/** Sort axis. Only real fields — there is no "most tasks" without runs to count. */
export type AgentSort = 'name' | 'model' | 'status' | 'recent';

/** The filter axes the filter bar sets and the grid reads. */
export interface AgentFilters {
  status: AgentStatusFilter;
  search: string;
  sort: AgentSort;
  project: string;
  starredOnly: boolean;
}

/** One agent's recorded work inside the loaded window. */
export interface AgentRunStats {
  runs: number;
  completed: number;
  failed: number;
  cancelled: number;
  /** completed ÷ (completed + failed), or `null` when nothing finished either way. */
  successRate: number | null;
  /** Mean duration over the runs that measured one. */
  avgDurationMs: number | null;
  /** How many runs measured a duration — the rest are unknown, not zero. */
  measuredDurations: number;
  /** Reported completion tokens, summed. */
  tokens: number;
  tokensMeasured: number;
  /** Runs per day across the window, oldest first. */
  series: number[];
  /** Newest run in the window, for "last active". */
  lastRunAt?: string;
  /** Newest run's outcome, so a row can show it without re-scanning the list. */
  lastRunStatus?: AgentRunStatus;
}

/** What an agent is wired to. Every field is a real lookup, never a stored flag. */
export interface AgentAssociations {
  /** Board cards assigned to it. */
  cards: number;
  cardsDone: number;
  /** Cron schedules that name it. */
  schedules: number;
  /** Of those, the enabled ones — the only ones that will actually fire. */
  schedulesEnabled: number;
  /** Soonest upcoming run of those schedules. */
  nextRunAt?: string;
  /** Channels it is allowed to answer on. */
  channels: number;
  /** Group rooms it is a member of. */
  rooms: number;
  /** Workflows whose graph references it (`agent.ref`). */
  workflows: number;
  /** Projects whose graph references it. */
  projects: number;
  /** Distinct categories of the skills it may use — its real tool set. */
  skillCategories: string[];
  /** Skills and workflows attached, for the "wired up" figure. */
  skills: number;
  attachedWorkflows: number;
}

/** One agent task in flight (`status: 'running'`). */
export interface WorkingAgent {
  runId: string;
  agentId: string;
  name: string;
  label: string;
  modelId: string;
  startedAt: string;
  /** Model rounds completed so far, when the run reports them. */
  rounds?: number;
  trigger: AgentRunTrigger;
}

/** A KPI tile. Deltas are only set where a previous window really has a baseline. */
export interface AgentKpi {
  key: 'online' | 'tasks' | 'quality' | 'tokens' | 'scheduled';
  label: string;
  value: string;
  detail: string;
  delta: number | null;
  tone: 'accent' | 'cyan' | 'green' | 'amber' | 'pink';
}
