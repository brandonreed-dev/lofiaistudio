import { useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Task } from '@lofiaistudio/shared';
import { useCollection, useUsers, runWorkflow, updateEntity } from '@/lib/queries/collections';
import { useAppDialog } from '@/components/ui/dialog';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { useChatStore } from '@/stores/chatStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useTasksStore } from '@/stores/tasksStore';
import { assigneeOptions, boardSummary, filterTasks, resolveAssignee, tasksByColumn } from './taskBoardHelpers';
import { useTaskBoard } from './hooks/useTaskBoard';
import { useTaskHotkeys } from './hooks/useTaskHotkeys';
import { taskBrief } from './parts/TaskAgentPanel';
import { TaskBoardHeader } from './parts/TaskBoardHeader';
import { TaskBoardView } from './parts/TaskBoardView';
import { TaskDetailDrawer } from './parts/TaskDetailDrawer';
import { TaskFilterBar } from './parts/TaskFilterBar';
import { TaskIntegrationsDialog } from './parts/TaskIntegrationsDialog';
import { TaskListView } from './parts/TaskListView';
import { useProjectScope } from '../shared/useProjectScope';
import { ModelParamsDrawer } from '../shared/params/ModelParamsDrawer';
import { TextModelParams } from '../shared/params/TextModelParams';

/**
 * The Tasks panel: a Kanban board over the real `tasks` collection.
 *
 * Deliberately thin (see `docs/panel-refactor-pattern.md`): the header, the filter bar,
 * the columns, the cards, the list and the drawer read the store and their own props.
 * What stays here is what genuinely crosses them — the derived lists, the selected card,
 * the two overlay flags and the write surface.
 *
 * It is *not* the Jobs panel: a card here has a status and a priority, a job is a cron
 * schedule. See `docs/tasks-board.md`.
 */
export function TasksPanel() {
  const navigate = useNavigate();
  const dialog = useAppDialog();
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const setChatInput = useChatStore((state) => state.setInput);

  const { data: tasks = [], isLoading, isError } = useCollection('tasks');
  const { data: agents = [] } = useCollection('agents');
  const { data: users = [] } = useUsers();
  const { data: projects = [] } = useCollection('projects');
  const { data: workflows = [] } = useCollection('workflows');
  const { data: integrations = [] } = useCollection('integrations');

  const view = useTasksStore((state) => state.view);
  const setView = useTasksStore((state) => state.setView);
  const query = useTasksStore((state) => state.query);
  const assigneeId = useTasksStore((state) => state.assigneeId);
  const priority = useTasksStore((state) => state.priority);
  const label = useTasksStore((state) => state.label);
  const selectedTaskId = useTasksStore((state) => state.selectedTaskId);
  const selectTask = useTasksStore((state) => state.selectTask);
  const quickAddColumn = useTasksStore((state) => state.quickAddColumn);
  const openQuickAdd = useTasksStore((state) => state.openQuickAdd);

  const [integrationsOpen, setIntegrationsOpen] = useState(false);
  const [showParams, setShowParams] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const actions = useTaskBoard(tasks);
  const assignees = useMemo(() => assigneeOptions(agents, users), [agents, users]);
  const { isVisible } = useProjectScope();

  const filters = useMemo(() => ({ query, assigneeId, priority, label }), [assigneeId, label, priority, query]);
  // Scope first, then the filter bar: the scope is the board's project (the global one every panel
  // follows), and the counts beside the filters state what is left of it.
  const scoped = useMemo(() => tasks.filter((task) => isVisible(task)), [isVisible, tasks]);
  const visible = useMemo(() => filterTasks(scoped, filters), [filters, scoped]);
  const columns = useMemo(() => tasksByColumn(visible), [visible]);

  const selected = useMemo(() => tasks.find((task) => task.id === selectedTaskId) ?? null, [selectedTaskId, tasks]);
  const assigneeFor = useCallback((task: Task) => resolveAssignee(task.assigneeId, agents, users), [agents, users]);
  const selectedAssignee = selected ? assigneeFor(selected) : null;
  const selectedAgent =
    selected && selectedAssignee?.kind === 'agent'
      ? (agents.find((agent) => agent.id === selected.assigneeId) ?? null)
      : null;

  const connectedIntegrations = useMemo(
    () =>
      integrations.filter((integration) => integration.status === 'connected').map((integration) => integration.name),
    [integrations],
  );

  const onNewTask = useCallback(() => {
    setView('board');
    openQuickAdd('todo');
  }, [openQuickAdd, setView]);

  useTaskHotkeys({
    onFocusSearch: () => searchRef.current?.focus(),
    onNewTask,
    onEscape: () => {
      if (integrationsOpen) setIntegrationsOpen(false);
      else selectTask(null);
    },
  });

  /**
   * Hand a card to its agent.
   *
   * The brief carries an `@name` mention, which is what routes a Chat message to that
   * agent's own model and prompt — the panel does not pretend the agent has already run.
   */
  const askAgent = useCallback(
    (task: Task, agentName: string) => {
      const draft = useChatStore.getState().input.trim();
      const brief = taskBrief(task, agentName);
      setChatInput(draft ? `${draft}\n\n${brief}` : brief);
      pushToast(`@${agentName} briefed in the Chat composer`);
      void navigate('/text');
    },
    [navigate, pushToast, setChatInput],
  );

  const onDelete = useCallback(
    async (task: Task) => {
      const confirmed = await dialog.confirm({
        title: 'Delete this task?',
        message: `“${task.name}” will be removed from the board. This cannot be undone.`,
        confirmLabel: 'Delete',
        danger: true,
      });
      if (confirmed) await actions.deleteTask(task.id);
    },
    [actions, dialog],
  );

  return (
    <div className="relative flex h-full flex-col px-7 pb-12 pt-6">
      {dialog.dialog}

      <div>
        <TaskBoardHeader
          connectedIntegrations={connectedIntegrations}
          onNewTask={onNewTask}
          onOpenIntegrations={() => setIntegrationsOpen(true)}
          onOpenParams={() => setShowParams(true)}
        />
        <TaskFilterBar
          searchRef={searchRef}
          assignees={assignees}
          summary={boardSummary(scoped.length, visible.length)}
        />
      </div>

      {isLoading ? (
        <div>
          <LoadingState />
        </div>
      ) : isError ? (
        <div>
          <ErrorState title="Could not load the board" message="The tasks collection did not respond." />
        </div>
      ) : view === 'board' ? (
        <TaskBoardView
          columns={columns}
          assigneeFor={assigneeFor}
          quickAddColumn={quickAddColumn}
          onOpenQuickAdd={openQuickAdd}
          onCloseQuickAdd={() => openQuickAdd(null)}
          onCreate={(status, title) => void actions.createTask(status, title)}
          onOpenCard={selectTask}
          onDropCard={(id, status, beforeId) => void actions.moveTask(id, status, beforeId)}
        />
      ) : (
        <TaskListView
          columns={columns}
          assigneeFor={assigneeFor}
          onOpenCard={selectTask}
          emptyMessage={
            tasks.length === 0
              ? 'Create your first task — press C, or use a column’s ＋ Add card.'
              : 'No task matches these filters. Clear them to see the board.'
          }
        />
      )}

      {selected && (
        <TaskDetailDrawer
          key={selected.id}
          task={selected}
          assignee={selectedAssignee}
          assignees={assignees}
          agent={selectedAgent}
          projects={projects}
          workflows={workflows}
          onClose={() => selectTask(null)}
          onUpdate={(patch) => void actions.updateTask(selected.id, patch)}
          onDelete={() => void onDelete(selected)}
          onAddSubtask={(title) => void actions.addSubtask(selected.id, title)}
          onToggleSubtask={(subtaskId) => void actions.toggleSubtask(selected.id, subtaskId)}
          onAddComment={(body) => void actions.addComment(selected.id, body)}
          onAskAgent={() => selectedAgent && askAgent(selected, selectedAgent.name)}
          onRunWorkflow={(workflowId) => void runWorkflow(workflowId)}
        />
      )}

      {showParams && (
        <ModelParamsDrawer label="Model & parameters" onClose={() => setShowParams(false)}>
          <TextModelParams />
        </ModelParamsDrawer>
      )}

      <TaskIntegrationsDialog
        open={integrationsOpen}
        integrations={integrations}
        onClose={() => setIntegrationsOpen(false)}
        onOpenIntegrations={() => {
          setIntegrationsOpen(false);
          void navigate('/integrations');
        }}
        onDisconnect={(integrationId) => {
          void updateEntity('integrations', integrationId, { status: 'disconnected' });
        }}
      />
    </div>
  );
}
