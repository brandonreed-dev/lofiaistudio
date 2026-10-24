import { useQuery } from '@tanstack/react-query';
import type {
  Agent,
  CalendarEvent,
  Integration,
  JobStatus,
  Organization,
  Project,
  Skill,
  Task,
  TaskSchedule,
  User,
  Workflow,
  WorkflowRun,
} from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * The orchestration collections and the CRUD that used to live in `orchestrationStore`.
 *
 * Reads are queries, keyed per collection; the actions are plain async functions rather
 * than hooks so their call sites keep their existing shape (`await createEntity(name,
 * payload)`). They invalidate the `['collection']` prefix — every collection the view is
 * watching — and push their toasts through the UI slice. `loadAll()`'s blanket "reload
 * every collection after every write" becomes "refetch what is on screen".
 */

export type CollectionName =
  | 'agents'
  | 'workflows'
  | 'skills'
  /** Kanban board cards — the Tasks panel. */
  | 'tasks'
  /** Cron schedules — the Jobs panel. Renamed from `tasks` (migration 0001). */
  | 'taskSchedules'
  | 'calendarEvents'
  | 'projects'
  | 'integrations'
  | 'users'
  /** Organizations — the Users panel's Organizations tab. */
  | 'organizations';

export type EntityOf<K extends CollectionName> = {
  agents: Agent;
  workflows: Workflow;
  skills: Skill;
  tasks: Task;
  taskSchedules: TaskSchedule;
  calendarEvents: CalendarEvent;
  projects: Project;
  integrations: Integration;
  users: User;
  organizations: Organization;
}[K];

export const collectionKeys = {
  /** `['collection', name]`; invalidating `['collection']` hits every list. */
  name: (name: CollectionName) => ['collection', name] as const,
  workflowRuns: ['collection', 'workflow-runs'] as const,
};

/** One collection, keyed by name. */
export function useCollection<K extends CollectionName>(name: K) {
  return useQuery({
    queryKey: collectionKeys.name(name),
    queryFn: () => api<EntityOf<K>[]>(`/api/${name}`),
  });
}

/** The workflow-runs list; its endpoint is `/api/workflow-runs`, not a collection name. */
export function useWorkflowRuns() {
  return useQuery({
    queryKey: collectionKeys.workflowRuns,
    queryFn: () => api<WorkflowRun[]>('/api/workflow-runs'),
  });
}

/** Users, which the server may not expose yet — a missing endpoint means an empty list. */
export function useUsers() {
  return useQuery({
    queryKey: collectionKeys.name('users'),
    queryFn: () => api<User[]>('/api/users'),
    retry: false,
  });
}

function pushToast(message: string): void {
  useOrchestrationStore.getState().pushToast(message);
}

/** Invalidate every collection — the retry hook for a view whose data failed to load. */
export function refreshCollections(): void {
  void queryClient.invalidateQueries({ queryKey: ['collection'] });
}

/** Create an entity in a collection. */
export async function createEntity<K extends CollectionName>(
  collection: K,
  payload: Partial<EntityOf<K>>,
): Promise<EntityOf<K>> {
  const entity = await api<EntityOf<K>>(`/api/${collection}`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  refreshCollections();
  pushToast('Created successfully');
  return entity;
}

/** Update an entity in a collection. */
export async function updateEntity<K extends CollectionName>(
  collection: K,
  id: string,
  payload: Partial<EntityOf<K>>,
): Promise<EntityOf<K>> {
  const entity = await api<EntityOf<K>>(`/api/${collection}/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  refreshCollections();
  pushToast('Saved changes');
  return entity;
}

/** Delete an entity from a collection. */
export async function deleteEntity<K extends CollectionName>(collection: K, id: string): Promise<void> {
  await api<boolean>(`/api/${collection}/${id}`, { method: 'DELETE' });
  refreshCollections();
  pushToast('Deleted');
}

/** Run a workflow, then refresh; surface the run's own toast messages. */
export async function runWorkflow(id: string): Promise<WorkflowRun> {
  const run = await api<WorkflowRun>(`/api/workflows/${id}/run`, {
    method: 'POST',
    body: JSON.stringify({ trigger: 'manual' }),
  });
  refreshCollections();
  pushToast(`${run.workflowName} ${run.status}`);
  for (const toast of run.toastMessages ?? []) pushToast(toast);
  return run;
}

/** What running a scheduled job did, whichever kind it is. */
export interface JobRunOutcome {
  /** A job names a workflow or an agent, and the route answers differently for each. */
  kind: 'workflow' | 'agent';
  status: JobStatus;
  /** The workflow's name, or the agent run's label — whatever the endpoint reported. */
  label: string;
}

/**
 * Run a scheduled job now, then refresh.
 *
 * The endpoint answers with **two different shapes**: a `WorkflowRun` for a workflow job, and
 * an `AgentTaskResult` (`{ run: AgentRun, reply, toolsEnabled }`) for an agent-backed one.
 * This used to assume the first, so running an agent job toasted "undefined undefined" — and
 * because an agent run is recorded in a different collection, the list it appears in was never
 * refreshed either.
 */
export async function runJob(id: string): Promise<JobRunOutcome> {
  const response = await api<Record<string, unknown>>(`/api/taskSchedules/${id}/run`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  refreshCollections();
  // Agent runs live under their own query key, so the collection invalidation misses them.
  void queryClient.invalidateQueries({ queryKey: ['agentRuns'] });

  const outcome = jobRunOutcome(id, response);
  pushToast(`${outcome.label} ${outcome.status}`);
  return outcome;
}

/**
 * Read the run endpoint's answer, whichever shape came back.
 *
 * The agent shape is detected by the nested `run` object, which a `WorkflowRun` never has.
 */
function jobRunOutcome(id: string, response: Record<string, unknown>): JobRunOutcome {
  const agentRun = response.run as { status?: unknown; label?: unknown } | undefined;
  if (agentRun && typeof agentRun.status === 'string') {
    return {
      kind: 'agent',
      status: agentRun.status as JobStatus,
      label: typeof agentRun.label === 'string' ? agentRun.label : id,
    };
  }
  return {
    kind: 'workflow',
    status: typeof response.status === 'string' ? (response.status as JobStatus) : 'pending',
    label: typeof response.workflowName === 'string' ? response.workflowName : id,
  };
}
