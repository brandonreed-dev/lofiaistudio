import type { Agent, McpToolInfo, Skill, Workflow } from '@lofiaistudio/shared';
import type { CraftAgentApp } from '../services/craft/craftRegistry.js';
import { visibleCraftTools } from './craftTools.js';

/**
 * What an agent can call **this turn**, and what it asked for but cannot use.
 *
 * Both halves are needed for an honest answer. The old context only listed ready integrations, so a
 * model asked "do you have WordCraft?" had no way to tell "not configured" from "enabled but not
 * connected" — and answered from the skill list instead. A reason is a fact the model can relay.
 */
export interface UnavailableIntegration {
  id: string;
  name: string;
  reason: string;
}

export interface AgentIntegrations {
  craft: {
    ready: CraftAgentApp[];
    unavailable: UnavailableIntegration[];
  };
  mcp: {
    ready: Array<{ id: string; name: string; tools: McpToolInfo[] }>;
    unavailable: UnavailableIntegration[];
  };
}

/**
 * The capabilities section of an agent's system message.
 *
 * The tool definitions themselves reach the model through the tool loop, but a model asked "what can
 * you do?" has no way to read them back — and without this section it cannot even see the distinction
 * between a skill and a workflow. Listing names and descriptions here is what makes the agent able to
 * answer the question and to pick the right tool on the first round.
 *
 * Integrations get two things the other families do not need:
 *
 * - a **status line first**, so an unavailable app is visible even when the rest of this text is
 *   truncated by a small context window;
 * - **only the tools the loop will actually offer** (`visibleCraftTools`), so a read-only app cannot
 *   be described as if it could write.
 */
export function agentCapabilitiesContext(
  agent: Agent,
  skills: Skill[],
  workflows: Workflow[],
  integrations: AgentIntegrations,
  subagents: Agent[],
): string {
  /**
   * Long descriptions are clamped: this text lives in every agent turn's system prompt, and a
   * bloated one is what pushes a small context window past the context-shift strategy's limit.
   */
  const MAX_LINE_CHARS = 220;
  const MAX_TOTAL_CHARS = 2_400;
  const fit = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

  const lines = [
    `You are ${agent.name} (${agent.role}). You have access to the capabilities below; call the matching tool with concrete arguments when a request needs one.`,
  ];

  /**
   * The integration status is deliberately **before** the long lists. A model answers "do you have
   * WordCraft?" from what it can see, and a truncated tail is indistinguishable from "not there".
   */
  const status: string[] = [];
  for (const app of integrations.craft.ready) {
    status.push(`- ${app.name} — available (${visibleCraftTools(app).length} tools).`);
  }
  for (const app of integrations.craft.unavailable) {
    status.push(`- ${app.name} — ${app.reason}`);
  }
  for (const server of integrations.mcp.ready) {
    status.push(`- ${server.name} — available (${server.tools.length} tools).`);
  }
  for (const server of integrations.mcp.unavailable) {
    status.push(`- ${server.name} — ${server.reason}`);
  }
  if (status.length > 0) {
    lines.push(
      'Integration status (authoritative for this turn; if an integration is unavailable, tell the user the reason rather than saying you have no such tool):',
      ...status,
    );
  }

  if (skills.length > 0) {
    lines.push(
      'Skills:',
      ...skills.map(
        (skill) => `- ${fit(`${skill.name} — ${skill.description || 'No description provided.'}`, MAX_LINE_CHARS)}`,
      ),
    );
  }
  if (workflows.length > 0) {
    lines.push(
      'Workflows:',
      ...workflows.map(
        (workflow) =>
          `- ${fit(`${workflow.name} — ${workflow.description || 'No description provided.'}`, MAX_LINE_CHARS)}`,
      ),
    );
  }
  if (integrations.craft.ready.length > 0) {
    lines.push(
      'ArtCraft apps available now:',
      ...integrations.craft.ready.map((app) => {
        const tools = visibleCraftTools(app).map((tool) => tool.title ?? tool.name);
        return `- ${fit(`${app.name}: ${tools.join(', ')}`, MAX_LINE_CHARS)}`;
      }),
    );
  }
  if (integrations.mcp.ready.length > 0) {
    lines.push(
      'MCP servers available now:',
      ...integrations.mcp.ready.map((server) => {
        const tools = server.tools.map((tool) => tool.title ?? tool.name);
        return `- ${fit(`${server.name}: ${tools.join(', ')}`, MAX_LINE_CHARS)}`;
      }),
    );
  }
  if (subagents.length > 0) {
    lines.push('Other agents you can delegate work to:', ...subagents.map((sub) => `- ${sub.name} (${sub.role})`));
  }
  const capabilities = agent.capabilities;
  const permissions: string[] = [];
  if (capabilities.skillRead) permissions.push('read skills');
  if (capabilities.skillCreate) permissions.push('create skills');
  if (capabilities.skillUpdate) permissions.push('edit skills');
  if (capabilities.skillDelete) permissions.push('delete skills');
  if (capabilities.projectRead) permissions.push('read project nodes');
  if (capabilities.projectWrite) permissions.push('edit project nodes');
  if (permissions.length > 0) lines.push(`Studio permissions: ${permissions.join(', ')}.`);

  const joined = lines.join('\n');
  if (joined.length <= MAX_TOTAL_CHARS) return joined;
  const suffix = '…\n(… capabilities list truncated — every tool is still callable.)';
  return `${joined.slice(0, MAX_TOTAL_CHARS - suffix.length)}${suffix}`;
}
