import { WebSocket } from 'ws';
import { OllamaAdapter } from '../adapters/ollama.js';
import { GroupChatOrchestrator } from '../groupChatOrchestrator.js';
import type { GroupChatServerRequest } from '@lofiaistudio/shared';

export async function handleGroupChatMessage(
  ws: WebSocket,
  payload: GroupChatServerRequest['payload'],
  adapter: OllamaAdapter,
  options: { signal?: AbortSignal } = {},
) {
  const resolvedAgents = payload.agents;
  const agentOrder = payload.agentOrder.length > 0 ? payload.agentOrder : payload.agents.map(a => a.id);
  const rounds = payload.rounds || 1;
  const mode = payload.mode ?? 'round-robin';

  console.log(
    `[GroupChat] Starting ${mode} orchestration for room ${payload.roomId} with ${resolvedAgents.length} agents, ${rounds} round(s)` +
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
    judgeAgentId: payload.judgeAgentId,
    juryAgentIds: payload.juryAgentIds,
    maxRounds: payload.maxRounds,
    maxTurns: payload.maxTurns,
    signal: options.signal,
  });

  try {
    await orchestrator.run();
    console.log(`[GroupChat] Finished orchestration for room ${payload.roomId}`);
  } catch (err) {
    console.error(`[GroupChat] Orchestration failed for room ${payload.roomId}:`, err);
    ws.send(JSON.stringify({
      type: 'error',
      requestId: payload.roomId,
      error: err instanceof Error ? err.message : 'Group chat orchestration failed',
    }));
  }
}