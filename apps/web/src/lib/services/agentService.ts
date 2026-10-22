import type { AgentRun } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * Running an agent.
 *
 * `POST /api/agents/:id/run` is the one action that turns a click into recorded agent
 * work: the server resolves the agent's model and system prompt, gives it the skills
 * and workflows it may use, records an `AgentRun`, and answers with the reply. The
 * panel shows the run, not the reply, so this returns the whole result.
 */

export interface AgentTaskResult {
  run: AgentRun;
  reply: string;
  /** False when the runtime cannot host the agent's tools (they are Ollama-only). */
  toolsEnabled: boolean;
}

export async function runAgentTask(
  agentId: string,
  prompt: string,
  options: { trigger?: 'manual' | 'schedule'; scheduleId?: string } = {},
): Promise<AgentTaskResult> {
  const body: Record<string, unknown> = { prompt, trigger: options.trigger ?? 'manual' };
  if (options.scheduleId) body.scheduleId = options.scheduleId;

  return api<AgentTaskResult>(`/api/agents/${agentId}/run`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
