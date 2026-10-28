import { WebSocket } from 'ws';
import { GroupChatOrchestrator } from '../groupChatOrchestrator.js';
import type { ChatCapableAdapter } from '../adapters/base.js';
import type { GroupChatTargetResolver } from '../groupChatOrchestrator.js';
import type { GroupChatServerRequest, RuntimeType } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { createLogger } from '../services/logger.js';

const log = createLogger('group-chat');

export async function handleGroupChatMessage(
  ws: WebSocket,
  payload: GroupChatServerRequest['payload'],
  /**
   * The fallback adapter for a room whose models the resolver cannot name. Optional: a caller
   * that resolves every turn (the socket layer does) can pass `undefined` and let the room
   * report an unresolvable model on the turn that named it.
   */
  adapter: ChatCapableAdapter | undefined,
  options: {
    signal?: AbortSignal;
    /** Runtime id recorded for the fallback adapter. */
    runtime?: RuntimeType;
    /** Resolves the adapter for one agent's model, once per turn. */
    resolveTarget?: GroupChatTargetResolver;
  } = {},
) {
  const resolvedAgents = payload.agents;
  const agentOrder = payload.agentOrder.length > 0 ? payload.agentOrder : payload.agents.map((a) => a.id);
  const rounds = payload.rounds || 1;
  const mode = payload.mode ?? 'round-robin';

  log.info(
    `Starting ${mode} orchestration for room ${payload.roomId} with ${resolvedAgents.length} agents, ${rounds} round(s)` +
      (mode === 'judge-jury'
        ? `, judge=${payload.judgeAgentId ?? 'missing'}, jury=${(payload.juryAgentIds ?? agentOrder).length}, maxRounds=${payload.maxRounds ?? 3}, maxTurns=${payload.maxTurns ?? 12}`
        : ''),
  );

  const orchestrator = new GroupChatOrchestrator({
    ...defined('adapter', adapter),
    ...defined('runtime', options.runtime),
    ...defined('resolveTarget', options.resolveTarget),
    ws,
    roomId: payload.roomId,
    messages: payload.messages,
    agents: resolvedAgents,
    agentOrder,
    rounds,
    systemPrompt: payload.systemPrompt,
    contextWindowSize: 40,
    mode,
    ...defined('judgeAgentId', payload.judgeAgentId),
    ...defined('juryAgentIds', payload.juryAgentIds),
    ...defined('maxRounds', payload.maxRounds),
    ...defined('maxTurns', payload.maxTurns),
    ...defined('signal', options.signal),
  });

  try {
    await orchestrator.run();
    log.info(`Finished orchestration for room ${payload.roomId}`);
  } catch (err) {
    log.error({ err: err }, `Orchestration failed for room ${payload.roomId}:`);
    ws.send(
      JSON.stringify({
        type: 'error',
        requestId: payload.roomId,
        error: err instanceof Error ? err.message : 'Group chat orchestration failed',
      }),
    );
  }
}
