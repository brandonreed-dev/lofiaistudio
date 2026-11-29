import type { WebSocket } from 'ws';
import type { Agent, RuntimeType } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import type { GroupChatAgentInfo, GroupChatMessage, GroupChatMode, GroupJudgeDecisionInfo } from '@lofiaistudio/shared';
import type { UsageEvent } from '@lofiaistudio/shared';
import { asToolCapable, type ChatCapableAdapter } from './adapters/base.js';
import { loadEnabledAgentSkills, loadEnabledAgentWorkflows, runAgentToolChat } from './agentChatTools.js';
import { chunkTextForStream } from './agentTools/utils.js';
import { craftReadOnlyAccess } from './services/craft/index.js';
import { agentServerReport, callTool as callMcpTool, readOnlyMcpServers } from './services/mcp/mcpHost.js';
import { agentRepository } from './services/repositories/index.js';
import { selfOrigin } from './services/selfOrigin.js';
import {
  failAgentRun,
  finishAgentRun,
  startAgentRun,
  updateAgentRunProgress,
  type StartedAgentRun,
} from './services/agents/agentRunRecorder.js';
import {
  MAX_JUDGE_PARSE_FAILURES,
  buildJudgeDecisionPrompt,
  clampMaxRounds,
  clampMaxTurns,
  fallbackDecision,
  parseJudgeDirective,
  stripJudgeDirective,
  type JudgeDecision,
  type JudgeDecisionContext,
} from './groupChat/judgeDecision.js';
import { createLogger } from './services/logger.js';
import { measureUsage } from './services/usage/usageRecorder.js';
import type { GenerationTokenUsage } from '@lofiaistudio/shared';

const log = createLogger('group-chat');

/** Turn phase reported to the client so the UI can label the speaker. */
type TurnPhase = 'judge' | 'jury';

/**
 * What the socket layer hands a room: the adapter that serves one model, the runtime it came
 * from, and whether that runtime can run the tool loop.
 *
 * A room is not tied to one runtime any more — each agent's own model is resolved when its turn
 * starts, exactly as a chat turn is. There is no `allowTools` on the target: whether a turn can run
 * tools is the adapter's own answer (`asToolCapable`), so a resolver cannot claim a capability the
 * runtime does not have — the flag existed and could disagree with the object beside it.
 */
export interface GroupChatTarget {
  adapter: ChatCapableAdapter;
  /** Runtime/provider id recorded on the usage event and the agent run. */
  provider: string;
}

/** A resolver the room calls once per turn, for the model that turn names. */
export type GroupChatTargetResolver = (modelId: string) => Promise<GroupChatTarget | { error: string }>;

/**
 * Server-side group chat orchestrator.
 *
 * Takes a full conversation history + agent roster, then runs the room.
 * Two modes:
 *
 * - `round-robin`: N rounds of sequential agent turns (legacy behavior).
 * - `judge-jury`: a Judge agent acts as an active project manager — it posts a
 *   visible plan, delegates to the best-suited jury member, reviews the reply,
 *   and decides when the conversation is over. Every judge turn carries a
 *   machine-readable JSON directive that is parsed and stripped server-side.
 *
 * Streams tokens back via `group_token` events, sends `group_turn` events for
 * UI feedback (agent X is thinking…), and `group_judge_decision` when the Judge
 * picks the next speaker.
 */
export class GroupChatOrchestrator {
  /** The fallback adapter, used when no resolver is supplied (tests) or a model cannot be resolved. */
  private readonly adapter: ChatCapableAdapter | undefined;
  /** Runtime id recorded for the fallback adapter. */
  private readonly runtime: string;
  /** Per-turn resolution; absent means "every turn uses the fallback". */
  private readonly resolveTarget: GroupChatTargetResolver | undefined;
  private readonly ws: WebSocket;
  private readonly roomId: string;
  private readonly agents: GroupChatAgentInfo[];
  private readonly agentOrder: string[];
  private readonly rounds: number;
  private readonly systemPrompt: string;
  private readonly baseMessages: GroupChatMessage[];
  private readonly contextWindowSize: number;

  private readonly mode: GroupChatMode;
  /** Always present as a key; the value is set by the constructor's optional inputs. */
  private readonly judgeAgentId: string | undefined;
  private readonly juryAgentIds: string[] | undefined;
  private readonly maxRounds: number;
  private readonly maxTurns: number;
  /** Aborted by the WS router when the client disconnects / hits Stop. */
  private readonly signal: AbortSignal | undefined;

  private messages: GroupChatMessage[];

  constructor(opts: {
    /** Fallback adapter for a caller that does not resolve per turn. */
    adapter?: ChatCapableAdapter;
    /** Runtime id for the fallback adapter (`ollama` when a caller does not say). */
    runtime?: RuntimeType;
    /** Resolves the adapter for one model. Absent → every turn uses `adapter`. */
    resolveTarget?: GroupChatTargetResolver;
    ws: WebSocket;
    roomId: string;
    messages: GroupChatMessage[];
    agents: GroupChatAgentInfo[];
    agentOrder: string[];
    rounds: number;
    systemPrompt: string;
    contextWindowSize?: number;
    mode?: GroupChatMode;
    judgeAgentId?: string;
    juryAgentIds?: string[];
    maxRounds?: number;
    maxTurns?: number;
    signal?: AbortSignal;
  }) {
    this.adapter = opts.adapter;
    this.runtime = opts.runtime ?? 'ollama';
    this.resolveTarget = opts.resolveTarget;
    this.ws = opts.ws;
    this.roomId = opts.roomId;
    this.baseMessages = opts.messages;
    this.agents = opts.agents;
    this.agentOrder = opts.agentOrder;
    this.rounds = Math.max(1, Math.min(opts.rounds, 10));
    this.systemPrompt = opts.systemPrompt;
    this.contextWindowSize = opts.contextWindowSize ?? 40;
    this.mode = opts.mode ?? 'round-robin';
    this.judgeAgentId = opts.judgeAgentId;
    this.juryAgentIds = opts.juryAgentIds;
    this.maxRounds = clampMaxRounds(opts.maxRounds);
    this.maxTurns = clampMaxTurns(opts.maxTurns);
    this.signal = opts.signal;
    this.messages = [...opts.messages];
  }

  /**
   * Run the full orchestration. Returns the final message list.
   */
  async run(): Promise<GroupChatMessage[]> {
    if (this.mode === 'judge-jury') {
      const result = await this.runJudgeJury();
      if (result) return result;
      // Incomplete judge/jury configuration → degrade to round-robin rather
      // than failing the request.
    }
    return this.runRoundRobin();
  }

  /** Legacy mode: every agent in `agentOrder` speaks `rounds` times. */
  private async runRoundRobin(): Promise<GroupChatMessage[]> {
    const agentMap = new Map(this.agents.map((a) => [a.id, a]));

    for (let round = 1; round <= this.rounds; round++) {
      for (let turnIdx = 0; turnIdx < this.agentOrder.length; turnIdx++) {
        const agentId = this.agentOrder[turnIdx];
        if (agentId === undefined) continue;
        const agent = agentMap.get(agentId);
        if (!agent) continue;

        // The turn's message id is minted up-front so the client can attach
        // streamed tokens to the right placeholder message.
        const messageId = crypto.randomUUID();

        // Emit turn-started event
        this.emitTurnEvent(agent, round, turnIdx, 'started', messageId);

        // Build the turn result (assistant message)
        const turnMessage = await this.executeAgentTurn(agent, round, messageId);

        // Append the turn's response to the shared history
        this.messages.push(turnMessage);

        // Emit turn-completed event (carries the final content so the client
        // can commit it into the placeholder immediately)
        this.emitTurnEvent(agent, round, turnIdx, 'completed', messageId, turnMessage.content);
      }
    }

    // Emit finished event with all final messages
    this.emitFinished();
    return this.messages;
  }

  /**
   * Judge & Jury: the Judge plans, delegates, reviews and stops. Returns
   * `null` when the room's judge/jury configuration is unusable so `run()` can
   * degrade to round-robin.
   */
  private async runJudgeJury(): Promise<GroupChatMessage[] | null> {
    const agentMap = new Map(this.agents.map((a) => [a.id, a]));
    const judge = this.judgeAgentId ? agentMap.get(this.judgeAgentId) : undefined;
    const jury = (this.juryAgentIds?.length ? this.juryAgentIds : this.agentOrder)
      .filter((id) => id !== this.judgeAgentId)
      .map((id) => agentMap.get(id))
      .filter((a): a is GroupChatAgentInfo => Boolean(a) && a!.id !== this.judgeAgentId);

    if (!judge || jury.length === 0) {
      log.warn(
        `Room ${this.roomId} requested judge-jury but the judge/jury config is incomplete — falling back to round-robin`,
      );
      return null;
    }

    let turnIndex = 0; // total agent messages used (judge + jury)
    let lastSpeakerId: string | null = null;
    let parseFailures = 0;
    let stoppedByJudge = false;
    let round = 1;

    while (round <= this.maxRounds && turnIndex < this.maxTurns && !this.shouldStop()) {
      // ── 1. The Judge speaks (visible): plan on cycle 1, review afterwards.
      const task =
        round === 1
          ? 'Open the discussion: state your plan in one or two sentences, then delegate the first step.'
          : `Review the reply from ${this.agentName(lastSpeakerId)} and decide the next step.`;

      const judgeTurn = await this.runJudgeTurn(judge, {
        round,
        turnIndex,
        lastSpeakerId,
        jury,
        task,
        emitDecision: true,
      });
      turnIndex++;

      if (!judgeTurn.decision.parsed) {
        parseFailures++;
        log.warn(
          `Judge directive not machine-readable (${parseFailures}/${MAX_JUDGE_PARSE_FAILURES}) in room ${this.roomId}`,
        );
        if (parseFailures > MAX_JUDGE_PARSE_FAILURES) break;
      }

      if (judgeTurn.decision.action === 'stop') {
        stoppedByJudge = true;
        break;
      }

      if (turnIndex >= this.maxTurns || this.shouldStop()) break;

      // ── 2. The chosen jury member speaks (visible).
      const chosen = judgeTurn.decision.agentId ? agentMap.get(judgeTurn.decision.agentId) : undefined;
      const isValid = Boolean(chosen && chosen.id !== judge.id && jury.some((a) => a.id === chosen.id));

      let speaker: GroupChatAgentInfo | undefined = isValid ? chosen : undefined;
      if (!speaker) {
        const fb = fallbackDecision({
          judge,
          jury,
          round,
          maxRounds: this.maxRounds,
          turnIndex,
          maxTurns: this.maxTurns,
          lastSpeakerId,
          systemPrompt: this.systemPrompt,
        });
        speaker = fb.agentId ? agentMap.get(fb.agentId) : undefined;
      }
      if (!speaker) break;

      await this.runTurn(speaker, {
        round,
        turnIndex,
        phase: 'jury',
        instruction: isValid ? judgeTurn.decision.instruction : '',
      });
      turnIndex++;
      lastSpeakerId = speaker.id;
      round++;
    }

    // The Judge closes with a visible synthesis — unless it already said
    // "stop" (its stop message *is* the summary) or the client disconnected.
    if (!stoppedByJudge && !this.shouldStop() && turnIndex < this.maxTurns) {
      await this.runJudgeTurn(judge, {
        round,
        turnIndex,
        lastSpeakerId,
        jury,
        task: 'Close the discussion: begin with {"action":"stop","reason":"<why>"} and then give a concise final summary and the agreed outcome.',
        emitDecision: false,
      });
    }

    this.emitFinished();
    return this.messages;
  }

  /** Runs one jury turn (visible) with the Judge's optional instruction. */
  private async runTurn(
    agent: GroupChatAgentInfo,
    opts: { round: number; turnIndex: number; phase: TurnPhase; instruction?: string },
  ): Promise<GroupChatMessage> {
    const messageId = crypto.randomUUID();
    this.emitTurnEvent(agent, opts.round, opts.turnIndex, 'started', messageId, undefined, opts.phase);
    const message = await this.executeAgentTurn(agent, opts.round, messageId, {
      instruction: opts.instruction ?? '',
    });
    this.messages.push(message);
    this.emitTurnEvent(agent, opts.round, opts.turnIndex, 'completed', messageId, message.content, opts.phase);
    return message;
  }

  /**
   * Runs one Judge turn: a visible message plus a parsed directive.
   *
   * The model output is buffered (no live tokens) so the JSON directive can be
   * stripped before anything reaches the room; the visible remainder is then
   * re-emitted in chunks so the client still animates it.
   */
  private async runJudgeTurn(
    judge: GroupChatAgentInfo,
    opts: {
      round: number;
      turnIndex: number;
      lastSpeakerId: string | null;
      jury: GroupChatAgentInfo[];
      task: string;
      emitDecision: boolean;
    },
  ): Promise<{ decision: JudgeDecision; message: GroupChatMessage }> {
    const decisionCtx: JudgeDecisionContext = {
      judge,
      jury: opts.jury,
      round: opts.round,
      maxRounds: this.maxRounds,
      turnIndex: opts.turnIndex,
      maxTurns: this.maxTurns,
      lastSpeakerId: opts.lastSpeakerId,
      systemPrompt: this.systemPrompt,
    };

    const prompt = buildJudgeDecisionPrompt(decisionCtx, this.buildHistoryLines().join('\n'));
    const messageId = crypto.randomUUID();
    const assistantMsg: GroupChatMessage = {
      id: messageId,
      roomId: this.roomId,
      role: 'assistant',
      agentId: judge.id,
      agentName: judge.name,
      agentColor: `linear-gradient(135deg, ${judge.colorA}, ${judge.colorB})`,
      content: '',
      timestamp: new Date(),
    };

    this.emitTurnEvent(judge, opts.round, opts.turnIndex, 'started', messageId, undefined, 'judge');

    let raw = '';
    let reported: GenerationTokenUsage | undefined;
    try {
      const judgeTarget = await this.targetFor(judge.model);
      raw = await measureUsage(
        {
          modality: 'text',
          operation: 'chat',
          source: 'chat',
          runtime: judgeTarget.provider,
          modelId: judge.model,
          tokens: () => reported,
        },
        () =>
          judgeTarget.adapter.chat(
            judge.model,
            [
              { id: 'judge-system', role: 'system' as const, content: prompt.system, timestamp: new Date() },
              {
                id: 'judge-user',
                role: 'user' as const,
                content: `${prompt.user}\n\nTask: ${opts.task}`,
                timestamp: new Date(),
              },
            ],
            {},
            // No-op token sink: buffering keeps the directive out of the room.
            () => {},
            (usage) => {
              reported = usage;
            },
          ),
      );
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      log.error({ detail: errMsg }, `Judge ${judge.name} turn error:`);
      const failed: GroupChatMessage = { ...assistantMsg, content: `[Error: ${errMsg}]` };
      this.messages.push(failed);
      this.emitTurnEvent(judge, opts.round, opts.turnIndex, 'completed', messageId, failed.content, 'judge');
      return { decision: fallbackDecision(decisionCtx), message: failed };
    }

    const decision = parseJudgeDirective(raw, decisionCtx) ?? fallbackDecision(decisionCtx);
    const visible = stripJudgeDirective(raw) || this.defaultJudgeText(decision, judge, opts.jury);

    if (opts.emitDecision) this.emitJudgeDecision(decisionCtx, decision);

    for (const chunk of chunkTextForStream(visible)) {
      this.emitToken(judge, messageId, chunk);
    }

    assistantMsg.content = visible;
    this.messages.push(assistantMsg);
    this.emitTurnEvent(judge, opts.round, opts.turnIndex, 'completed', messageId, visible, 'judge');
    return { decision, message: assistantMsg };
  }

  /** Visible text used when the Judge emitted nothing but its directive. */
  private defaultJudgeText(decision: JudgeDecision, judge: GroupChatAgentInfo, jury: GroupChatAgentInfo[]): string {
    if (decision.action === 'stop') {
      return decision.reason || `${judge.name} has concluded the discussion.`;
    }
    const name = jury.find((a) => a.id === decision.agentId)?.name ?? 'the jury';
    return `Next up: ${name}${decision.reason ? ` — ${decision.reason}` : ''}.`;
  }

  private agentName(agentId: string | null): string {
    if (!agentId) return 'the previous speaker';
    return this.agents.find((a) => a.id === agentId)?.name ?? 'the previous speaker';
  }

  /** True when the client vanished or hit Stop — checked between turns. */
  private shouldStop(): boolean {
    if (this.signal?.aborted) return true;
    const state = (this.ws as { readyState?: number }).readyState;
    // Tests pass a minimal `{ send }` double, so a missing readyState counts as open.
    return state !== undefined && state !== 1; // 1 = WebSocket.OPEN
  }

  /** Windowed, speaker-attributed transcript shared by both modes. */
  /** The room's last user message — what the agent was asked, for the run record. */
  private lastUserLine(): string {
    const last = [...this.messages].reverse().find((message) => message.role === 'user');
    const text = (last?.content ?? '').trim();
    return text ? text.slice(0, 200) : 'Group room turn';
  }

  private buildHistoryLines(): string[] {
    const recentMessages = this.contextWindowSize > 0 ? this.messages.slice(-this.contextWindowSize) : this.messages;

    const lines: string[] = [];
    for (const msg of recentMessages) {
      if (msg.role === 'system') continue;
      if (msg.role === 'user') {
        lines.push(`User: ${msg.content}`);
      } else if (msg.agentName) {
        lines.push(`${msg.agentName}: ${msg.content}`);
      } else {
        lines.push(`Assistant: ${msg.content}`);
      }
    }
    return lines;
  }

  /** Participant roster description, marking the speaking agent. */
  private buildRoster(agentId: string): string {
    return this.agents.map((a) => `- ${a.name}${a.id === agentId ? ' (you)' : ''}: ${a.role}`).join('\n');
  }

  /**
   * The adapter for one turn's model.
   *
   * Resolution is **per turn** because a room's agents name their own models — a room can mix
   * llama.cpp, Unsloth and a cloud provider, which is what the Chat panel has always allowed.
   * When resolution fails and a fallback adapter exists, the turn runs on the fallback (the
   * pre-v0.2.0 behaviour, where every model went to Ollama); with no fallback the error becomes
   * the turn's `[Error: …]` content, which is how this room already reports a refused request.
   */
  private async targetFor(modelId: string): Promise<GroupChatTarget> {
    if (this.resolveTarget) {
      const target = await this.resolveTarget(modelId);
      if (!('error' in target)) return target;
      if (!this.adapter) throw new Error(target.error);
    }
    if (!this.adapter) throw new Error('No chat runtime is available for this room.');
    return { adapter: this.adapter, provider: this.runtime };
  }

  private async executeAgentTurn(
    agent: GroupChatAgentInfo,
    round: number,
    messageId: string,
    opts: { instruction?: string } = {},
  ): Promise<GroupChatMessage> {
    const assistantMsg: GroupChatMessage = {
      id: messageId,
      roomId: this.roomId,
      role: 'assistant',
      agentId: agent.id,
      agentName: agent.name,
      agentColor: `linear-gradient(135deg, ${agent.colorA}, ${agent.colorB})`,
      content: '',
      timestamp: new Date(),
    };

    // Construct the full prompt for this agent
    const turnPrompt = `You are ${agent.name}.
Your role: ${agent.role}

You are participating in a group conversation with the following participants:
${this.buildRoster(agent.id)}

=== Conversation History ===
${this.buildHistoryLines().join('\n')}

=== Current Turn (Round ${round}) ===
Now it's YOUR turn, ${agent.name}. Continue the conversation naturally, responding to points made by the user or other participants if appropriate. Do NOT prefix your response with your name. Just speak as ${agent.name}.${opts.instruction ? `\n\nThe orchestrator (Judge) has instructed you to: ${opts.instruction}` : ''}`;

    let run: StartedAgentRun | undefined;
    /**
     * Close the turn's run from the same usage measurement that recorded it, so the
     * two rows report one duration and one token count.
     */
    const closeRun = (usage: UsageEvent): void => {
      if (!run) return;
      finishAgentRun(run.run.id, {
        status: usage.status === 'completed' ? 'completed' : 'failed',
        ...defined('durationMs', usage.durationMs),
        ...defined('tokens', usage.tokens),
        ...defined('error', usage.error),
      });
    };

    try {
      // Resolve the adapter before anything is recorded, so the run carries the runtime the
      // turn actually used (and a room whose model cannot be resolved fails as a turn, not as
      // an unhandled throw).
      const target = await this.targetFor(agent.model);
      const toolAdapter = asToolCapable(target.adapter);
      // Determine if this agent has tools (skills/workflows)
      const skills = loadEnabledAgentSkills(agent.id);
      const workflows = loadEnabledAgentWorkflows(agent.id);
      const capSkillRead = agent.capabilities?.skillRead ?? false;
      const capSkillCreate = agent.capabilities?.skillCreate ?? false;
      const capSkillUpdate = agent.capabilities?.skillUpdate ?? false;
      const capSkillDelete = agent.capabilities?.skillDelete ?? false;
      const capProjectRead = agent.capabilities?.projectRead ?? false;
      const capProjectWrite = agent.capabilities?.projectWrite ?? false;
      const hasAgentLevelTools =
        capSkillRead || capSkillCreate || capSkillUpdate || capSkillDelete || capProjectRead || capProjectWrite;
      const hasToolSkills = skills.length > 0;
      const hasToolWorkflows = workflows.length > 0;
      // A room turn has **no approver**, so Craft contributes reading tools only — and it can be the
      // only reason a turn has a tool loop at all. The room payload carries the agent's public face,
      // not its stored grants, so the grant is read from the agent record this turn is for.
      const storedAgent = agentRepository.list().find((entry) => entry.id === agent.id);
      const craft = craftReadOnlyAccess(storedAgent?.craftAppIds);
      // MCP follows the same no-approver rule: the agent's grant, then reading tools only.
      const mcpReport = await agentServerReport(storedAgent?.mcpServerIds);
      const mcpServers = readOnlyMcpServers(mcpReport.servers);
      const mcpCall = mcpServers.length > 0 ? callMcpTool : undefined;
      const hasTools =
        hasToolSkills || hasToolWorkflows || hasAgentLevelTools || Boolean(craft) || mcpServers.length > 0;

      /**
       * One run per agent turn.
       *
       * A room turn is agent work like any other, so it is recorded here rather
       * than only inside the tool path: the panel's figures must count every
       * surface that used an agent, not just the ones with skills attached.
       */
      run = startAgentRun({
        agentId: agent.id,
        label: this.lastUserLine(),
        trigger: 'room',
        roomId: this.roomId,
        modelId: agent.model,
        runtime: target.provider,
        toolsEnabled: hasTools && Boolean(toolAdapter),
      });

      if (hasTools && toolAdapter) {
        // Build a synthetic Agent record for runAgentToolChat
        const fullAgent: Agent = {
          id: agent.id,
          name: agent.name,
          role: agent.role,
          model: agent.model,
          systemPrompt: agent.systemPrompt ?? '',
          status: 'active',
          project: agent.project ?? '',
          avatar: agent.avatar,
          ...defined('avatarImageUrl', agent.avatarImageUrl),
          colorA: agent.colorA,
          colorB: agent.colorB,
          skillIds: agent.skillIds,
          workflowIds: agent.workflowIds,
          runCount: 0,
          capabilities: {
            skillRead: capSkillRead,
            skillCreate: capSkillCreate,
            skillUpdate: capSkillUpdate,
            skillDelete: capSkillDelete,
            projectRead: capProjectRead,
            projectWrite: capProjectWrite,
          },
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        const baseMessages = [
          { role: 'system' as const, content: turnPrompt },
          { role: 'user' as const, content: 'Continue the conversation.' },
        ];

        let reported: GenerationTokenUsage | undefined;
        const result = await measureUsage(
          {
            modality: 'text',
            operation: 'chat',
            source: 'chat',
            runtime: target.provider,
            modelId: agent.model,
            tokens: () => reported,
            onRecord: closeRun,
          },
          () =>
            runAgentToolChat({
              adapter: toolAdapter,
              modelId: agent.model,
              baseMessages,
              params: {},
              skills,
              workflows,
              agent: fullAgent,
              apiBaseUrl: selfOrigin(),
              // Reading tools only: a room turn has nobody to ask, so a write is never offered.
              ...(craft ? { craftApps: craft.apps, craftCall: craft.call } : {}),
              ...(mcpCall ? { mcpServers, mcpCall } : {}),
              onToken: (token: string) => {
                this.emitToken(agent, messageId, token);
              },
              // Several model rounds produce this one reply; the runner sums them.
              onUsage: (usage) => {
                reported = usage;
              },
              // The room's own abort signal, so a Stop ends the turn.
              ...defined('signal', this.signal ?? run?.signal),
              onRound: (completed) => {
                if (run) updateAgentRunProgress(run.run.id, completed);
              },
            }),
        );

        assistantMsg.content = result;
      } else {
        // Plain chat (no tools) — use streaming chat
        let reported: GenerationTokenUsage | undefined;
        const result = await measureUsage(
          {
            modality: 'text',
            operation: 'chat',
            source: 'chat',
            runtime: target.provider,
            modelId: agent.model,
            tokens: () => reported,
            onRecord: closeRun,
          },
          () =>
            target.adapter.chat(
              agent.model,
              [
                { id: 'system', role: 'system' as const, content: turnPrompt, timestamp: new Date() },
                {
                  id: 'user-prompt',
                  role: 'user' as const,
                  content: 'Continue the conversation.',
                  timestamp: new Date(),
                },
              ],
              {},
              (token: string) => {
                this.emitToken(agent, messageId, token);
              },
              (usage) => {
                reported = usage;
              },
            ),
        );

        assistantMsg.content = result;
      }
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      log.error({ detail: errMsg }, `Agent ${agent.name} turn error:`);
      // A turn that threw still consumed a run slot; record it as failed rather
      // than leaving it `running` and inflating the panel's "working now".
      if (run) {
        failAgentRun(run.run.id, error);
      } else {
        // The turn threw before a model was reached — its adapter could not be resolved. The
        // attempt still happened, so it is recorded (with no runtime to name) rather than
        // vanishing from the Agents panel's history.
        const attempted = startAgentRun({
          agentId: agent.id,
          label: this.lastUserLine(),
          trigger: 'room',
          roomId: this.roomId,
          modelId: agent.model,
        });
        failAgentRun(attempted.run.id, error);
      }
      assistantMsg.content = `[Error: ${errMsg}]`;
    }

    return assistantMsg;
  }

  /** One streamed token for a turn's message. */
  private emitToken(agent: GroupChatAgentInfo, messageId: string, token: string): void {
    try {
      this.ws.send(
        JSON.stringify({
          type: 'group_token',
          payload: { roomId: this.roomId, agentId: agent.id, messageId, token },
        }),
      );
    } catch {
      // WebSocket may be closed
    }
  }

  private emitTurnEvent(
    agent: GroupChatAgentInfo,
    round: number,
    turnIndex: number,
    status: 'started' | 'completed',
    messageId: string,
    content?: string,
    phase: TurnPhase = 'jury',
  ): void {
    try {
      this.ws.send(
        JSON.stringify({
          type: 'group_turn',
          payload: {
            roomId: this.roomId,
            agentId: agent.id,
            agentName: agent.name,
            round,
            // In judge-jury mode the cycle budget is `maxRounds`; the round-robin
            // `rounds` value is unrelated there.
            totalRounds: this.mode === 'judge-jury' ? this.maxRounds : this.rounds,
            turnIndex,
            totalAgents: this.agentOrder.length,
            status,
            messageId,
            phase,
            ...(content !== undefined ? { content } : {}),
          },
        }),
      );
    } catch {
      // WebSocket may be closed
    }
  }

  /** Reports the Judge's parsed directive so the UI can show who's next. */
  private emitJudgeDecision(ctx: JudgeDecisionContext, decision: JudgeDecision): void {
    const payload: GroupJudgeDecisionInfo = {
      roomId: this.roomId,
      round: ctx.round,
      turnIndex: ctx.turnIndex,
      action: decision.action,
      decidedAgentId: decision.agentId,
      decidedAgentName: decision.agentId ? (ctx.jury.find((a) => a.id === decision.agentId)?.name ?? null) : null,
      reason: decision.reason,
    };
    try {
      this.ws.send(JSON.stringify({ type: 'group_judge_decision', payload }));
    } catch {
      // WebSocket may be closed
    }
  }

  private emitFinished(): void {
    try {
      this.ws.send(
        JSON.stringify({
          type: 'group_finished',
          payload: {
            roomId: this.roomId,
            finalMessages: this.messages,
          },
        }),
      );
    } catch {
      // WebSocket may be closed
    }
  }
}
