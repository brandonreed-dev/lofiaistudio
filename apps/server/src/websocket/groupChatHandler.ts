import { WebSocket } from 'ws';
import { OllamaAdapter } from '../adapters/ollama.js';
import { GroupChatOrchestrator } from '../groupChatOrchestrator.js';
import type { GroupChatServerRequest } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { createLogger } from '../services/logger.js';

const log = createLogger('group-chat');

export async function handleGroupChatMessage(
  ws: WebSocket,
  payload: GroupChatServerRequest['payload'],
  adapter: OllamaAdapter,
  options: { signal?: AbortSignal } = {},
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
    adapter,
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
