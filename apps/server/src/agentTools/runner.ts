import type { Agent, Skill, Workflow, TextGenerationParams } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import type { OllamaAdapter, OllamaChatApiMessage } from '../adapters/ollama.js';
import type { UsageListener } from '../adapters/base.js';
import { MAX_TOOL_ROUNDS, MGMT_MUTATION_TOOL_IDS, MGMT_SKILL_READ, TOOL_SYSTEM_HINT } from './constants.js';
import { buildOllamaToolsFromSkills, invokeSkillForAgentChat } from './skillTools.js';
import { buildOllamaToolsFromWorkflows, invokeWorkflowForAgentChat } from './workflowTools.js';
import { handleUserMgmtIntent, safeBuildManagementTools } from './managementTools.js';
import { safeBuildProjectTools } from './projectTools.js';
import { chunkTextForStream, extractQuotedName, findSkillByIdOrName } from './utils.js';
import { skillRepository } from '../services/repositories/index.js';
import { createLogger } from '../services/logger.js';
const log = createLogger('agent-tools');

export interface AgentToolChatOptions {
  /**
   * The Ollama adapter's tool-calling round.
   *
   * Narrowed from the whole `OllamaAdapter` because this loop calls exactly one method on it
   * (`chatCompleteRound`) — and the group-chat orchestrator, which now accepts any
   * chat-capable runtime, needs a type it can honestly say a non-Ollama adapter *does not*
   * satisfy. The socket layer decides `allowTools`; this type is what that decision means.
   */
  adapter: Pick<OllamaAdapter, 'chatCompleteRound'>;
  modelId: string;
  baseMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  params: TextGenerationParams;
  skills: Skill[];
  workflows: Workflow[];
  /** Optional Agent record. If provided, management capabilities are injected as built-in tools. */
  agent?: Agent;
  /**
   * The chat session this loop belongs to, when it came from one.
   *
   * Recorded on a skill run so the Skills panel can say where a tool call came from —
   * the same provenance `AgentRun.sessionId` carries. Absent for a group room and for a
   * scheduled task, which have no chat session to name.
   */
  sessionId?: string;
  apiBaseUrl: string;
  onToken: (t: string) => void;
  /** Called once, after the loop, with the token counts summed over every model round. */
  onUsage?: UsageListener;
  /**
   * Aborted when the caller stops the run.
   *
   * Checked before each round and handed to the adapter, so a Stop stops the model
   * call in flight *and* prevents the next one — the difference between a
   * cancelled run and a run that keeps spending CPU after being cancelled.
   */
  signal?: AbortSignal;
  /**
   * Called after each completed round, with the 1-based round number.
   *
   * This is the only honest progress signal this build has: a tool-loop reply is
   * several model calls, and "round 3" is a fact where a percentage would be a
   * guess. The agent-run recorder writes it to the run row so the panel can show
   * it while the run is still going.
   */
  onRound?: (round: number) => void;
}

/** Token totals across tool rounds. `saw*` keeps "reported as 0" distinct from "not reported". */
interface TokenTotals {
  prompt: number;
  completion: number;
  sawPrompt: boolean;
  sawCompletion: boolean;
}

/**
 * Runs the tool-calling loop and reports the usage it can see. A single chat
 * request can be several model calls, so the counts are summed, not last-wins:
 * the reply's cost is all of the rounds it took to produce it. Runtimes that do
 * not report counts leave `onUsage` uncalled rather than reporting an inferred 0.
 */
export async function runAgentToolChat(options: AgentToolChatOptions): Promise<string> {
  const totals: TokenTotals = { prompt: 0, completion: 0, sawPrompt: false, sawCompletion: false };
  try {
    return await runAgentToolRounds(options, totals);
  } finally {
    if ((totals.sawPrompt || totals.sawCompletion) && options.onUsage) {
      try {
        options.onUsage({
          ...(totals.sawPrompt ? { prompt: totals.prompt } : {}),
          ...(totals.sawCompletion ? { completion: totals.completion } : {}),
          total: totals.prompt + totals.completion,
        });
      } catch (error) {
        // Telemetry must not turn a delivered reply into a failed chat.
        log.warn(`Usage listener failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}

async function runAgentToolRounds(options: AgentToolChatOptions, totals: TokenTotals): Promise<string> {
  // Build tools from skills and workflows
  const { tools: skillTools, toolNameToSkillId } = buildOllamaToolsFromSkills(options.skills);
  const { tools: workflowTools, toolNameToWorkflowId } = buildOllamaToolsFromWorkflows(options.workflows);
  const allTools = [...skillTools, ...workflowTools];
  // Build management tools from agent capabilities if available
  let mgmtHandlers = new Map<string, (args: Record<string, unknown>) => Promise<unknown>>();
  if (options.agent) {
    const mgmt = safeBuildManagementTools(options.agent);
    allTools.push(...mgmt.tools);
    mgmtHandlers = mgmt.handlers;
    // Build project management tools for agents assigned to the LoFi AI Studio reference project.
    // Agents have a `project` field that stores the project name (e.g. "LoFi AI Studio").
    if (options.agent.project === 'LoFi AI Studio') {
      const proj = safeBuildProjectTools(options.agent);
      allTools.push(...proj.tools);
      for (const [key, handler] of proj.handlers) {
        mgmtHandlers.set(key, handler);
      }
    }
  }
  // Edge case: if there are no tools at all but we entered this function, return a plain response
  if (allTools.length === 0) {
    return 'No tools are available for this agent.';
  }
  const allSkillsById = new Map(options.skills.map((s) => [s.id, s]));
  const allWorkflowsById = new Map(options.workflows.map((w) => [w.id, w]));
  /**
   * Provenance for every skill run this loop records.
   *
   * `defined` rather than `{ agentId: options.agent?.id }`: `exactOptionalPropertyTypes`
   * separates an absent key from one set to `undefined`, so the key has to stay out when
   * there is no agent or no session.
   */
  const skillOrigin = {
    ...defined('agentId', options.agent?.id),
    ...defined('sessionId', options.sessionId),
  };
  // Snapshot of skills before any tool calls, for hallucination verification
  const skillsSnapshot = new Set(skillRepository.list().map((s) => `${s.id}:${s.name}`));
  const ollamaMessages: OllamaChatApiMessage[] = [];
  if (options.baseMessages[0]?.role === 'system') {
    // Remove the CRITICAL RULE part from the hint since we handle this server-side now
    const cleanHint = TOOL_SYSTEM_HINT;
    ollamaMessages.push({
      role: 'system',
      content: `${options.baseMessages[0].content}\n\n${cleanHint}`,
    });
    ollamaMessages.push(...options.baseMessages.slice(1).map((m) => ({ role: m.role, content: m.content })));
  } else {
    ollamaMessages.push({ role: 'system', content: TOOL_SYSTEM_HINT });
    ollamaMessages.push(...options.baseMessages.map((m) => ({ role: m.role, content: m.content })));
  }
  // â”€â”€ Pre-process user message for management intent â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Bypass the model's inability to call Ollama function tools by intercepting
  // management requests directly from the user's text.
  const lastUserMsg = [...options.baseMessages].reverse().find((m) => m.role === 'user');
  if (lastUserMsg && options.agent) {
    const mgmtResult = handleUserMgmtIntent(lastUserMsg.content, options.agent);
    if (mgmtResult) {
      // Management intent detected and handled. Inject the result and let the model
      // generate a natural-language response based on the real outcome.
      log.info(`[runAgentToolChat] Intercepted management intent: ${mgmtResult.toolName}`);
      // Pre-seed the conversation with the tool call and its result
      ollamaMessages.push({
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            function: {
              name: mgmtResult.toolName,
              arguments: '{}',
            },
          },
        ],
      } as unknown as OllamaChatApiMessage);
      ollamaMessages.push({
        role: 'tool',
        content: mgmtResult.toolContent,
        tool_name: mgmtResult.toolName,
      });
      // Update the successfulMgmtCalls tracker for the post-loop verification
      try {
        const parsed = JSON.parse(mgmtResult.toolContent) as Record<string, unknown>;
        if (parsed.success === true && MGMT_MUTATION_TOOL_IDS.has(mgmtResult.toolName)) {
          // Skill was mutated â€” update snapshot expectations
          // (We'll just let the final DB check pass since the DB actually changed)
        }
      } catch {
        // ignore
      }
      // If this was a read-only operation, just return the data directly
      if (mgmtResult.toolName === MGMT_SKILL_READ) {
        const allSkills = skillRepository.list();
        const skillName = extractQuotedName(lastUserMsg.content);
        let responseText: string;
        if (skillName) {
          const skill = findSkillByIdOrName(allSkills, skillName);
          if (skill) {
            responseText = `Yes, I can see "${skill.name}" (category: ${skill.category}, type: ${skill.executionType}, enabled: ${skill.enabled}).`;
          } else {
            responseText = `No, I don't see a skill named "${skillName}". The available skills are: ${allSkills.map((s) => `"${s.name}"`).join(', ')}.`;
          }
        } else {
          responseText = `Here are the installed skills: ${allSkills.map((s) => `"${s.name}" (${s.category}, ${s.executionType})`).join(', ')}.`;
        }
        for (const chunk of chunkTextForStream(responseText)) {
          options.onToken(chunk);
        }
        return responseText;
      }
    }
  }
  let round = 0;
  while (round < MAX_TOOL_ROUNDS) {
    // A Stop between rounds must end the loop rather than start another model
    // call, and it must surface as an error: returning a text reply here would
    // record a cancelled run as a successful one.
    if (options.signal?.aborted) throw new Error('Cancelled.');
    let resultMessage: OllamaChatApiMessage | undefined;
    try {
      const response = await options.adapter.chatCompleteRound(
        options.modelId,
        ollamaMessages,
        options.params,
        allTools,
        options.signal,
      );
      resultMessage = response.message;
      if (response.usage) {
        if (response.usage.prompt !== undefined) {
          totals.prompt += response.usage.prompt;
          totals.sawPrompt = true;
        }
        if (response.usage.completion !== undefined) {
          totals.completion += response.usage.completion;
          totals.sawCompletion = true;
        }
      }
    } catch (err) {
      // A cancellation is not a tool failure: it must reach the caller so the run
      // is recorded as cancelled rather than answered with an apology.
      if (options.signal?.aborted) throw err;
      // If Ollama tool-calling fails, gracefully return the error text
      const errorText = `I encountered an error while processing tools: ${err instanceof Error ? err.message : String(err)}. Please try again or rephrase your request.`;
      for (const chunk of chunkTextForStream(errorText)) {
        options.onToken(chunk);
      }
      return errorText;
    }
    // Every round is one model call, including the one that finally answers, so
    // this is a real step count rather than a count of tool calls.
    options.onRound?.(round + 1);
    if (!resultMessage) {
      const errorText = 'The model did not return a response. Please try again.';
      for (const chunk of chunkTextForStream(errorText)) {
        options.onToken(chunk);
      }
      return errorText;
    }
    const toolCalls = resultMessage.tool_calls;
    if (!toolCalls?.length) {
      const text = resultMessage.content ?? '';
      for (const chunk of chunkTextForStream(text)) {
        options.onToken(chunk);
      }
      return text;
    }
    ollamaMessages.push({
      role: 'assistant',
      content: resultMessage.content ?? '',
      tool_calls: toolCalls as any,
    });
    for (const tc of toolCalls) {
      const fn = tc.function;
      if (!fn?.name) continue;
      let toolContent: string;
      try {
        let args: Record<string, unknown> = {};
        try {
          args = fn.arguments ? (JSON.parse(fn.arguments) as Record<string, unknown>) : {};
        } catch {
          args = {};
        }
        // 1. Check if this is a management tool (agent capabilities)
        const mgmtHandler = mgmtHandlers.get(fn.name);
        if (mgmtHandler) {
          const out = await mgmtHandler(args);
          toolContent = typeof out === 'string' ? out : JSON.stringify(out);
        } else {
          // 2. Check if this is a skill tool
          const skillId = toolNameToSkillId.get(fn.name);
          if (skillId) {
            const skill = allSkillsById.get(skillId);
            if (!skill) {
              toolContent = JSON.stringify({ error: `Unknown skill tool: ${fn.name}` });
            } else {
              // The run is recorded by the invoker, from the measurement of the call
              // itself — the old `runs7d`/`usedBy` bump here was a second, partial
              // counter that the panel could not reconcile with the workflow runner's.
              const out = await invokeSkillForAgentChat(skill, args, options.apiBaseUrl, skillOrigin);
              toolContent = typeof out === 'string' ? out : JSON.stringify(out);
            }
          } else {
            // 3. Check if this is a workflow tool
            const workflowId = toolNameToWorkflowId.get(fn.name);
            if (workflowId) {
              const workflow = allWorkflowsById.get(workflowId);
              if (!workflow) {
                toolContent = JSON.stringify({ error: `Unknown workflow tool: ${fn.name}` });
              } else {
                const out = await invokeWorkflowForAgentChat(workflow, args, options.apiBaseUrl);
                toolContent = typeof out === 'string' ? out : JSON.stringify(out);
              }
            } else {
              toolContent = JSON.stringify({ error: `Unknown tool: ${fn.name}` });
            }
          }
        }
      } catch (err) {
        toolContent = JSON.stringify({
          error: err instanceof Error ? err.message : String(err),
        });
      }
      ollamaMessages.push({ role: 'tool', content: toolContent, tool_name: fn.name });
    }
    round++;
  }
  // If we exhausted all rounds but still have partial conversation, return the last assistant text
  //
  // `||`, not `??`: every tool round pushes an assistant message, and its content is
  // `''` when the model only called tools. With `??` the fallback below could never
  // fire, so a model that looped for eight rounds without producing text left the
  // user with an empty reply instead of the explanation that was written for it.
  const lastText =
    ollamaMessages
      .filter(
        (m): m is { role: 'assistant'; content: string } => m.role === 'assistant' && typeof m.content === 'string',
      )
      .pop()?.content ||
    'I exceeded the maximum number of tool call rounds. Please try breaking your request into smaller steps.';
  // â”€â”€ Final DB-verified check â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const skillsAfter = new Set(skillRepository.list().map((s) => `${s.id}:${s.name}`));
  const skillsChanged =
    skillsSnapshot.size !== skillsAfter.size || !Array.from(skillsSnapshot).every((key) => skillsAfter.has(key));
  if (
    /\b(creat(ed|e)|delet(e|ed)|remov(e|ed)|updat(e|ed))\b/i.test(lastText) &&
    /\b(skill|skills)\b/i.test(lastText) &&
    !skillsChanged
  ) {
    const correctedText =
      'I was unable to complete that management operation. The skill database was not modified. Please check that the skill name is correct and try again, or use the Skills panel in the UI to manage skills directly.';
    for (const chunk of chunkTextForStream(correctedText)) {
      options.onToken(chunk);
    }
    return correctedText;
  }
  for (const chunk of chunkTextForStream(lastText)) {
    options.onToken(chunk);
  }
  return lastText;
}
