import { useCallback, useState } from 'react';
import type { Agent, AgentStatus } from '@lofiaistudio/shared';
import { useAppDialog } from '@/components/ui/dialog';
import { createEntity, deleteEntity, updateEntity } from '@/lib/queries/collections';
import { useCancelAgentRun } from '@/lib/queries/agentRuns';
import { runAgentTask } from '@/lib/services/agentService';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useAssistantStore } from '@/stores/assistantStore';
import { duplicateAgentPayload } from '../agentHelpers';

/**
 * The panel's one write surface.
 *
 * Called once at the root and handed down, so the card, the card menu and the details
 * drawer share a single path for every action — including the error handling, which is
 * the part that drifts when three components each own their own copy.
 */
export interface AgentActions {
  /** Ask the agent to do something, and record the run. */
  run: (agent: Agent) => Promise<void>;
  /** Stop a run that is in flight (the server aborts it). */
  cancel: (runId: string) => Promise<void>;
  duplicate: (agent: Agent) => Promise<void>;
  setStatus: (agent: Agent, status: AgentStatus) => Promise<void>;
  remove: (agent: Agent, impact: string) => Promise<void>;
  /** Chat with the agent — opens the assistant dock with it selected. */
  chat: (agent: Agent) => void;
  /**
   * Open the agent editor: `agent` to change an existing one, nothing to create one.
   *
   * Lands on **Configure**, because that is what "Edit" means — the card's own click opens
   * the same lightbox on Overview.
   */
  edit: (agent?: Agent) => void;
  /** True while an action is in flight, so buttons can be disabled. */
  busy: boolean;
}

export function useAgentActions(): AgentActions {
  const dialog = useAppDialog();
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const openDrawer = useOrchestrationStore((state) => state.openDrawer);
  // "Chat" opens the assistant dock on this agent. It used to open the floating `ChatBox` through
  // orchestration state; that surface is gone, so the action targets the one that exists.
  const setAssistantAgentId = useAssistantStore((state) => state.setAgentId);
  const setAssistantOpen = useAssistantStore((state) => state.setOpen);
  const cancelRun = useCancelAgentRun();
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (agent: Agent) => {
      // The prompt is the agent's brief, so it is asked for rather than invented: a
      // one-click "Run" with a canned task would record work nobody requested.
      const prompt = await dialog.prompt({
        title: `Run ${agent.name}`,
        message: 'What should it do? This is recorded as the run\u2019s task.',
        placeholder: 'e.g. Summarise today\u2019s inbox and list anything urgent',
        confirmLabel: 'Run',
      });
      if (!prompt?.trim()) return;

      setBusy(true);
      try {
        const result = await runAgentTask(agent.id, prompt.trim());
        pushToast(
          result.toolsEnabled
            ? `${agent.name} finished`
            : `${agent.name} finished — its tools were unavailable on this runtime`,
        );
      } catch (error) {
        // The run row records the failure too; this is the human-facing half.
        pushToast(error instanceof Error ? error.message : `Could not run ${agent.name}`);
      } finally {
        setBusy(false);
      }
    },
    [dialog, pushToast],
  );

  const cancel = useCallback(
    async (runId: string) => {
      try {
        await cancelRun.mutateAsync(runId);
        pushToast('Run stopped');
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Could not stop the run');
      }
    },
    [cancelRun, pushToast],
  );

  const duplicate = useCallback(
    async (agent: Agent) => {
      try {
        await createEntity('agents', duplicateAgentPayload(agent));
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Could not duplicate the agent');
      }
    },
    [pushToast],
  );

  const setStatus = useCallback(
    async (agent: Agent, status: AgentStatus) => {
      try {
        await updateEntity('agents', agent.id, { status });
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Could not update the agent');
      }
    },
    [pushToast],
  );

  const remove = useCallback(
    async (agent: Agent, impact: string) => {
      const confirmed = await dialog.confirm({
        title: `Delete ${agent.name}?`,
        message: impact,
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!confirmed) return;
      try {
        await deleteEntity('agents', agent.id);
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Could not delete the agent');
      }
    },
    [dialog, pushToast],
  );

  const chat = useCallback(
    (agent: Agent) => {
      // Selecting the agent first means the dock's next turn runs on its model and prompt, which is
      // what "Chat with this agent" means. It opens over the current page rather than navigating to
      // the Chat panel — the dock's own "Open in Chat" is the handoff for that.
      setAssistantAgentId(agent.id);
      setAssistantOpen(true);
    },
    [setAssistantAgentId, setAssistantOpen],
  );

  const edit = useCallback(
    (agent?: Agent) => {
      openDrawer('agent', agent?.id ?? null, 'configure');
    },
    [openDrawer],
  );

  return { run, cancel, duplicate, setStatus, remove, chat, edit, busy };
}
