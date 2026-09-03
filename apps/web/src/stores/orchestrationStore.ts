import { create } from 'zustand';
import type {
  ActivityEvent,
  Agent,
  DashboardSummary,
  Integration,
  Project,
  Skill,
  TaskSchedule,
  User,
  Workflow,
  WorkflowRun,
} from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { exportFilteredActivity as exportActivityToDownload } from '@/lib/services/activityExport';
import { createOrchestrationUiSlice, type DrawerKind, type OrchestrationUiSlice, type Toast } from './orchestrationUi';

// Re-exported for backward compatibility with existing `@/stores/orchestrationStore` imports
export type { DrawerKind, Toast };

type CollectionName =
  | 'agents'
  | 'workflows'
  | 'skills'
  | 'tasks'
  | 'projects'
  | 'integrations'
  | 'users';

type EntityMap = {
  agents: Agent;
  workflows: Workflow;
  skills: Skill;
  tasks: TaskSchedule;
  projects: Project;
  integrations: Integration;
  users: User;
};

interface OrchestrationState extends OrchestrationUiSlice {
  agents: Agent[];
  workflows: Workflow[];
  workflowRuns: WorkflowRun[];
  skills: Skill[];
  tasks: TaskSchedule[];
  projects: Project[];
  integrations: Integration[];
  users: User[];
  activity: ActivityEvent[];
  summary: DashboardSummary | null;
  isLoading: boolean;
  error: string | null;

  loadAll: () => Promise<void>;
  loadSummary: () => Promise<void>;
  loadFilteredActivity: (params: Record<string, string | undefined>) => Promise<ActivityEvent[]>;
  exportFilteredActivity: (params: Record<string, string | undefined>, format: 'csv' | 'json') => Promise<void>;
  loadCollection: <K extends CollectionName>(collection: K) => Promise<EntityMap[K][]>;
  createEntity: <K extends CollectionName>(collection: K, payload: Partial<EntityMap[K]>) => Promise<EntityMap[K]>;
  updateEntity: <K extends CollectionName>(
    collection: K,
    id: string,
    payload: Partial<EntityMap[K]>
  ) => Promise<EntityMap[K]>;
  deleteEntity: <K extends CollectionName>(collection: K, id: string) => Promise<void>;
  runWorkflow: (id: string) => Promise<WorkflowRun>;
  runTask: (id: string) => Promise<WorkflowRun>;
}

export const useOrchestrationStore = create<OrchestrationState>((set, get) => {
  // UI slice (drawer/command/agent chat/toasts) with auto-dismiss wired in
  const uiSlice = createOrchestrationUiSlice<OrchestrationState>({
    scheduleToastDismiss: (id) => window.setTimeout(() => get().dismissToast(id), 2600),
  })(set);

  return {
    agents: [],
    workflows: [],
    workflowRuns: [],
    skills: [],
    tasks: [],
    projects: [],
    integrations: [],
    users: [],
    activity: [],
    summary: null,
    isLoading: false,
    error: null,

    // UI state + actions via the shared slice
    ...uiSlice,

    loadFilteredActivity: async (params) => {
      set({ isLoading: true, error: null });
      try {
        const query = new URLSearchParams();
        Object.entries(params).forEach(([key, value]) => {
          if (value) query.set(key, value);
        });
        const activity = await api<ActivityEvent[]>(`/api/activity?${query.toString()}`);
        set({ activity, isLoading: false });
        return activity;
      } catch (error) {
        set({ error: error instanceof Error ? error.message : 'Failed to load activity', isLoading: false });
        return [];
      }
    },

    exportFilteredActivity: (params, format) => exportActivityToDownload(params, format),

  loadAll: async () => {
    set({ isLoading: true, error: null });
    try {
      const [
        agents,
        workflows,
        workflowRuns,
        skills,
        tasks,
        projects,
        integrations,
        activity,
        summary,
      ] = await Promise.all([
        api<Agent[]>('/api/agents'),
        api<Workflow[]>('/api/workflows'),
        api<WorkflowRun[]>('/api/workflow-runs'),
        api<Skill[]>('/api/skills'),
        api<TaskSchedule[]>('/api/tasks'),
        api<Project[]>('/api/projects'),
        api<Integration[]>('/api/integrations'),
        api<ActivityEvent[]>('/api/activity'),
        api<DashboardSummary>('/api/dashboard/summary'),
      ]);
      let users: User[] = [];
      try {
        users = await api<User[]>('/api/users');
      } catch {
        // /api/users may not exist yet; leave users as empty array
      }
      set({
        agents,
        workflows,
        workflowRuns,
        skills,
        tasks,
        projects,
        integrations,
        users,
        activity,
        summary,
        isLoading: false,
      });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to load orchestration data', isLoading: false });
    }
  },

  loadSummary: async () => {
    const [summary, activity, workflowRuns] = await Promise.all([
      api<DashboardSummary>('/api/dashboard/summary'),
      api<ActivityEvent[]>('/api/activity'),
      api<WorkflowRun[]>('/api/workflow-runs'),
    ]);
    set({ summary, activity, workflowRuns });
  },

  loadCollection: async (collection) => {
    const data = await api<EntityMap[typeof collection][]>(`/api/${collection}`);
    set({ [collection]: data } as unknown as Pick<OrchestrationState, typeof collection>);
    return data;
  },

  createEntity: async (collection, payload) => {
    const entity = await api<EntityMap[typeof collection]>(`/api/${collection}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    await get().loadAll();
    get().pushToast('Created successfully');
    return entity;
  },

  updateEntity: async (collection, id, payload) => {
    const entity = await api<EntityMap[typeof collection]>(`/api/${collection}/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    await get().loadAll();
    get().pushToast('Saved changes');
    return entity;
  },

  deleteEntity: async (collection, id) => {
    await api<boolean>(`/api/${collection}/${id}`, { method: 'DELETE' });
    await get().loadAll();
    get().pushToast('Deleted');
  },

  runWorkflow: async (id) => {
    const run = await api<WorkflowRun>(`/api/workflows/${id}/run`, {
      method: 'POST',
      body: JSON.stringify({ trigger: 'manual' }),
    });
    await get().loadAll();
    get().pushToast(`${run.workflowName} ${run.status}`);
    // Display any toast messages collected during workflow execution
    if (run.toastMessages && run.toastMessages.length > 0) {
      for (const toast of run.toastMessages) {
        get().pushToast(toast);
      }
    }
    return run;
  },

  runTask: async (id) => {
    const run = await api<WorkflowRun>(`/api/tasks/${id}/run`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    await get().loadAll();
    get().pushToast(`${run.workflowName} ${run.status}`);
    return run;
  },
  };
});
