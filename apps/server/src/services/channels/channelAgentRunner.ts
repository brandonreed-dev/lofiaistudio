/**
 * channelAgentRunner.ts
 *
 * One agent turn for a channel message.
 *
 * The runner is deliberately dumb about storage: the caller hands it the
 * conversation and it resolves the model, applies the agent's system prompt, and
 * returns the reply. That keeps it testable against a fake adapter registry and
 * keeps the transcript's ownership in one place.
 *
 * Model resolution mirrors `POST /api/chat/sessions/:id/summarize`: the adapter
 * registry is asked for the model and the result is narrowed to a chat-capable
 * adapter, so a channel can answer from a local runtime or a cloud provider
 * without either being special-cased here.
 */

import type { Agent, Channel, GenerationTokenUsage } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { asChatCapable } from '../../adapters/base.js';
import { measureUsage } from '../usage/usageRecorder.js';
import { finishAgentRun, startAgentRun } from '../agents/agentRunRecorder.js';

/** Sampling used for channel replies. */
const CHANNEL_PARAMS = { temperature: 0.7, maxTokens: 512 } as const;

/** One turn of the conversation handed to the model. */
export interface ChannelTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChannelAgentRunnerDeps {
  getAgent(agentId: string): Agent | null;
  registry: AdapterRegistry;
  /** Used when the channel's agent names no model (`config.defaultTextModel`). */
  defaultModel?: string;
}

/**
 * The agent that speaks for a channel: the first of its agents that still
 * exists. A channel whose agents were all deleted falls back to the default
 * model with no system prompt, which is better than going silent.
 */
export function resolveChannelAgent(channel: Channel, getAgent: (id: string) => Agent | null): Agent | null {
  for (const agentId of channel.agentIds) {
    const agent = getAgent(agentId);
    if (agent) return agent;
  }
  return null;
}

/**
 * The inbound text, for the run record.
 *
 * The last user turn is the message being answered, so it is what the agent was
 * asked — stored as written rather than summarised.
 */
function channelTurnLabel(conversation: ChannelTurn[]): string {
  const last = [...conversation].reverse().find((turn) => turn.role === 'user');
  const text = (last?.content ?? '').trim();
  return text ? text.slice(0, 200) : 'Channel message';
}

/**
 * Run one turn. `conversation` is the transcript in order and already contains
 * the message being answered — the runner never appends a prompt of its own, so
 * the inbound text cannot be sent twice.
 */
export async function runChannelAgent(
  deps: ChannelAgentRunnerDeps,
  channel: Channel,
  conversation: ChannelTurn[],
): Promise<string> {
  const agent = resolveChannelAgent(channel, deps.getAgent);
  const modelId = agent?.model || deps.defaultModel;
  if (!modelId) {
    throw new Error(
      'No model to answer with. Give the channel an agent that has a model, or set a default text model.',
    );
  }

  const match = await deps.registry.findModel(modelId);
  const adapter = match ? asChatCapable(match.adapter) : undefined;
  if (!match || !adapter) {
    throw new Error(`No connected text model '${modelId}' to answer with.`);
  }

  const systemPrompt = agent?.systemPrompt?.trim();
  const messages = [
    ...(systemPrompt
      ? [{ id: 'channel-system', role: 'system' as const, content: systemPrompt, timestamp: new Date() }]
      : []),
    ...conversation.map((turn, index) => ({
      id: `channel-${index}`,
      role: turn.role,
      content: turn.content,
      timestamp: new Date(),
    })),
  ];

  let reported: GenerationTokenUsage | undefined;
  /**
   * The run record for this turn, when an agent is speaking.
   *
   * A channel whose agents were all deleted answers with the default model and no
   * persona — that is a reply, not agent work, so it writes a usage row and no run.
   */
  const run = agent
    ? startAgentRun({
        agentId: agent.id,
        label: channelTurnLabel(conversation),
        trigger: 'channel',
        channelId: channel.id,
        modelId: match.model.id,
        runtime: match.model.runtime,
      })
    : undefined;

  const reply = (
    await measureUsage(
      {
        modality: 'text',
        operation: 'chat',
        source: 'channel',
        modelId: match.model.id,
        runtime: match.model.runtime,
        tokens: () => reported,
        // The run row is closed from this same measurement, so both rows report one
        // duration and one token count rather than two clocks a few ms apart.
        onRecord: (usage) => {
          if (!run) return;
          finishAgentRun(run.run.id, {
            status: usage.status === 'completed' ? 'completed' : run.signal.aborted ? 'cancelled' : 'failed',
            ...defined('durationMs', usage.durationMs),
            ...defined('tokens', usage.tokens),
            ...defined('error', usage.error),
          });
        },
      },
      () =>
        adapter.chat(
          match.model.id,
          messages,
          { ...CHANNEL_PARAMS },
          undefined,
          (usage) => {
            reported = usage;
          },
          run?.signal,
        ),
    )
  ).trim();
  // An empty reply would render as a blank bubble in Telegram, which reads as a
  // broken bot — say something instead.
  return reply || '(the model returned an empty reply)';
}
