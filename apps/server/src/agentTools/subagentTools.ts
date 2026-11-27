import type { Agent } from '@lofiaistudio/shared';

/** The one built-in tool an agent uses to hand work to another agent. */
export const SUBAGENT_RUN = '_subagent_run';

/**
 * The tool definition for delegation.
 *
 * One tool with an `agent` argument rather than one tool per agent: the model sees a stable name,
 * and the allow-list is enforced here instead of being implied by whichever tools were injected.
 */
export function buildSubagentTool(subagents: Agent[]): unknown | null {
  if (subagents.length === 0) return null;
  return {
    type: 'function',
    function: {
      name: SUBAGENT_RUN,
      description:
        'Delegate a scoped task to another available agent. The subagent runs with its own model, skills and permissions and returns its reply.',
      parameters: {
        type: 'object',
        properties: {
          agent: {
            type: 'string',
            description: `The agent to use: ${subagents.map((agent) => agent.name).join(', ')}`,
          },
          task: {
            type: 'string',
            description: 'A self-contained task for the subagent, including any context it needs.',
          },
        },
        required: ['agent', 'task'],
      },
    },
  };
}

/** Resolve the requested agent by id or case-insensitive name, within the allow-list. */
export function resolveSubagent(subagents: Agent[], requested: unknown): Agent | undefined {
  const value = String(requested ?? '')
    .trim()
    .toLowerCase();
  if (!value) return undefined;
  return subagents.find((agent) => agent.id.toLowerCase() === value || agent.name.toLowerCase() === value);
}

/**
 * Run one subagent through the same manual-run route the Agents panel uses.
 *
 * The HTTP hop is deliberate: it resolves the subagent's own model and runtime, records its run,
 * and applies its own skills/permissions. Re-entering the tool loop in-process would bypass all
 * three.
 */
export async function invokeSubagentForAgentChat(
  agent: Agent,
  args: Record<string, unknown>,
  apiBaseUrl: string,
): Promise<{ agent: string; reply: string; toolsEnabled: boolean }> {
  const task = typeof args.task === 'string' ? args.task.trim() : '';
  if (!task) throw new Error('A subagent task is required.');

  const response = await fetch(`${apiBaseUrl.replace(/\/$/, '')}/api/agents/${encodeURIComponent(agent.id)}/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: task, trigger: 'manual' }),
  });
  const body = (await response.json()) as {
    success?: boolean;
    error?: string;
    data?: { reply?: string; toolsEnabled?: boolean };
  };
  if (!body.success || !body.data) {
    throw new Error(body.error ?? `${agent.name} could not complete the task (${response.status}).`);
  }
  return {
    agent: agent.name,
    reply: body.data.reply ?? '(the subagent returned no reply)',
    toolsEnabled: body.data.toolsEnabled === true,
  };
}
