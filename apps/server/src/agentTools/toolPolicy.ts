import type { McpToolInfo, Skill } from '@lofiaistudio/shared';
import { craftToolNeedsApproval, STUDIO_OPERATIONS, type CraftToolInfo } from '@lofiaistudio/shared';
import { MGMT_MUTATION_TOOL_IDS } from './constants.js';

/**
 * Whether one tool call has to be approved by a human before it runs.
 *
 * **Pure and total**: the inputs are the tool's name and what it resolved to, nothing else, so the rule
 * can be read, tested and argued about without a socket, a model or a repository. The runner asks this
 * question; `websocket/toolApprovals.ts` is the only thing that can answer "yes"; and an unanswered
 * question is a no.
 *
 * The rule is *what would change*, taken from the declaration that already exists for each family
 * rather than from a second list written here:
 *
 * | Family | Asked when | Where that comes from |
 * | --- | --- | --- |
 * | Management tools | the id is in `MGMT_MUTATION_TOOL_IDS` | `agentTools/constants.ts` |
 * | Studio skills | `STUDIO_OPERATIONS[operation].writes` | `packages/shared/src/studioOperations.ts` |
 * | HTTP skills | `method !== 'GET'` — and an absent method is a **POST** (`httpSkillExecutor` defaults it) | `Skill.method` |
 * | Workflow skills | always: a workflow runs whatever you built into it | `Skill.workflowId` |
 * | Workflow tools | always, same reason | the tool table the agent was given |
 *
 * Reads are not asked about, because a question nobody needs to answer is a question that trains
 * people to click through the ones that matter.
 */

/** The tool families, named the way the approval card names them. */
export type ToolApprovalKind = 'skill' | 'workflow' | 'studio' | 'craft' | 'mcp';

/** What the runner knows about a call when it asks. */
export interface ToolCallSubject {
  /** The tool name the model called, or the id of an intercepted management intent. */
  name: string;
  /** The skill the name resolved to, when it resolved to one. */
  skill?: Skill | undefined;
  /** True when the name resolved to a workflow **that exists** in the tool table. */
  runsWorkflow?: boolean;
  /** True when the name is one of the management tools this agent was given. */
  isManagementTool?: boolean;
  /** True when the call delegates work to another agent. */
  isSubagentTool?: boolean;
  /** The Craft tool the name resolved to, when it resolved to one. */
  craftTool?: CraftToolInfo | undefined;
  /** The MCP tool the name resolved to, when it resolved to one. */
  mcpTool?: McpToolInfo | undefined;
}

export interface ToolDecision {
  requiresApproval: boolean;
  kind: ToolApprovalKind;
  /**
   * One sentence for the card, naming what would change.
   *
   * Filled even when no approval is needed, so a caller never has to invent a sentence — but it is
   * only ever *shown* on a held call. It never contains the call's arguments: a skill input can carry a
   * mailbox body, and the card outlives the request.
   */
  reason: string;
}

/** Why a management mutation is a mutation, by family — one sentence, no per-tool copy. */
function managementReason(name: string): string {
  return name.startsWith('_mgmt_project_')
    ? "Changes the project's node graph."
    : 'Changes your skills, which the Skills panel and every workflow read from.';
}

/**
 * The skill branches.
 *
 * `executionType` is optional on stored rows: `internal` and an absent value both mean "nothing
 * executes here", so neither needs approval — the invoker answers with a note and records a skip.
 */
function skillDecision(skill: Skill): ToolDecision {
  if (skill.executionType === 'studio') {
    const meta = skill.operation ? STUDIO_OPERATIONS[skill.operation] : undefined;
    // An operation outside the table is refused by the executor and by the validator; nothing writes.
    if (!meta) return { requiresApproval: false, kind: 'studio', reason: 'A studio skill with no operation.' };
    return meta.writes
      ? { requiresApproval: true, kind: 'studio', reason: `“${skill.name}” — ${meta.summary}` }
      : { requiresApproval: false, kind: 'studio', reason: `“${skill.name}” only reads.` };
  }

  if (skill.executionType === 'workflow') {
    // A workflow skill always asks: the graph behind it can do anything, and this rows says nothing
    // about which nodes it has.
    return {
      requiresApproval: true,
      kind: 'workflow',
      reason: `“${skill.name}” runs a workflow — whatever you built into it runs too.`,
    };
  }

  if (skill.executionType === 'http') {
    const method = skill.method ?? 'POST';
    return method === 'GET'
      ? { requiresApproval: false, kind: 'skill', reason: `“${skill.name}” reads over GET.` }
      : {
          requiresApproval: true,
          kind: 'skill',
          reason: `“${skill.name}” sends a ${method} request, which can change something outside the Studio.`,
        };
  }

  return { requiresApproval: false, kind: 'skill', reason: `“${skill.name}” does nothing automatically.` };
}

/** The decision for one call. Total: every input shape lands on exactly one answer. */
export function decideToolCall(subject: ToolCallSubject): ToolDecision {
  if (subject.isManagementTool) {
    return MGMT_MUTATION_TOOL_IDS.has(subject.name)
      ? { requiresApproval: true, kind: 'studio', reason: managementReason(subject.name) }
      : { requiresApproval: false, kind: 'studio', reason: 'Reads Studio state.' };
  }

  if (subject.isSubagentTool) {
    return {
      requiresApproval: true,
      kind: 'studio',
      reason: 'Runs another agent, which can use its own skills and integrations.',
    };
  }

  if (subject.runsWorkflow) {
    return {
      requiresApproval: true,
      kind: 'workflow',
      reason: 'Runs a workflow — whatever you built into it runs too.',
    };
  }

  if (subject.skill) return skillDecision(subject.skill);

  if (subject.mcpTool) {
    // The MCP server's own annotations. An unannotated tool is a write, exactly as it is for Craft —
    // silence is not a promise, and an MCP server can change a project outside the Studio.
    const title = subject.mcpTool.title ?? subject.mcpTool.name;
    return craftToolNeedsApproval(subject.mcpTool)
      ? {
          requiresApproval: true,
          kind: 'mcp',
          reason: `“${title}” can change something outside the Studio through an MCP server.`,
        }
      : {
          requiresApproval: false,
          kind: 'mcp',
          reason: `“${title}” only reads.`,
        };
  }

  if (subject.craftTool) {
    // The declaration the Craft server already made. `craftToolNeedsApproval` reads the MCP
    // annotations and treats an unannotated tool as a write, so silence can never run unattended.
    return craftToolNeedsApproval(subject.craftTool)
      ? {
          requiresApproval: true,
          kind: 'craft',
          reason: `“${subject.craftTool.title ?? subject.craftTool.name}” can change a document in the Craft app.`,
        }
      : {
          requiresApproval: false,
          kind: 'craft',
          reason: `“${subject.craftTool.title ?? subject.craftTool.name}” only reads.`,
        };
  }

  // Nothing resolved, so nothing will run: the loop answers "Unknown tool" without executing. Asking
  // about it would be a dialog with no consequence.
  return { requiresApproval: false, kind: 'skill', reason: 'Not a tool this build can run.' };
}
