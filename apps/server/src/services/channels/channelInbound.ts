/**
 * channelInbound.ts
 *
 * What happens when a message arrives on a channel.
 *
 * Kept separate from the relay so the *decision* (record / reply / hold for
 * approval) is testable without a poll loop, and so the same function can serve
 * a future platform. All storage and agent work is injected, so this module has
 * no imports from the store or the adapters.
 */

import { defined } from '@lofiaistudio/shared';
import type { Channel, ChannelApproval, ChannelMessage } from '@lofiaistudio/shared';
import type { ChannelTransport, InboundMessage } from './relay.js';

/** Everything the handler needs from the app. */
export interface ChannelInboundDeps {
  listMessages(channelId: string): ChannelMessage[];
  addMessage(message: ChannelMessage): void;
  updateChannel(channelId: string, patch: Partial<Channel>): void;
  /** Run one agent turn and return the reply text. */
  runAgent(channel: Channel, prompt: string): Promise<string>;
  addApproval(approval: ChannelApproval): void;
  now(): string;
  newId(): string;
}

/** A one-line summary of a failure, for the transcript. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Record an inbound message and act on it according to the channel's behaviour:
 *
 *  - `readonly`  — record only, never reply.
 *  - `approval`  — record, draft a reply, and hold it for a human to approve.
 *  - `respond`   — record, reply, and record the reply.
 *
 * Redelivered messages are ignored: every platform here can resend something it did
 * not see acknowledged (Telegram `getUpdates`, Matrix `/sync` from the same `next_batch`),
 * so the same platform message id can arrive twice across a restart. An agent failure is written to the transcript instead of thrown, so a
 * broken model cannot spin the relay in a retry loop.
 */
export async function handleInboundMessage(
  deps: ChannelInboundDeps,
  channel: Channel,
  message: InboundMessage,
  transport: ChannelTransport,
): Promise<void> {
  const platformMessageId = String(message.messageId);
  const existing = deps.listMessages(channel.id);
  if (existing.some((entry) => entry.direction === 'in' && entry.platformMessageId === platformMessageId)) {
    return;
  }

  // Adopt the chat the first time we hear from it — this is what makes
  // "discover" work for a bot the user has just messaged.
  const { chatId } = message;
  if (channel.chatId !== chatId || channel.chatTitle !== message.chatTitle) {
    deps.updateChannel(channel.id, { chatId, chatTitle: message.chatTitle });
  }

  const timestamp = deps.now();
  deps.addMessage({
    id: deps.newId(),
    channelId: channel.id,
    role: 'user',
    direction: 'in',
    content: message.text,
    platformMessageId,
    timestamp,
  });
  deps.updateChannel(channel.id, { lastMessageAt: timestamp });

  if (channel.behavior === 'readonly') return;

  let reply: string;
  try {
    reply = await deps.runAgent(channel, message.text);
  } catch (error) {
    deps.addMessage({
      id: deps.newId(),
      channelId: channel.id,
      role: 'assistant',
      direction: 'out',
      content: `⚠️ The agent could not answer: ${messageOf(error)}`,
      timestamp: deps.now(),
    });
    return;
  }

  if (channel.behavior === 'approval') {
    deps.addApproval({
      id: deps.newId(),
      channelId: channel.id,
      chatId,
      inboundText: message.text,
      draftReply: reply,
      status: 'pending',
      createdAt: deps.now(),
    });
    return;
  }

  const sent = await transport.sendMessage(chatId, reply);
  deps.addMessage({
    id: deps.newId(),
    channelId: channel.id,
    role: 'assistant',
    direction: 'out',
    content: reply,
    // `sent` is optional at runtime even though the contract types it: a transport that posts
    // and returns nothing is easy to write, and losing a reply id is not worth throwing over.
    ...defined('platformMessageId', sent?.messageId ? String(sent.messageId) : undefined),
    timestamp: deps.now(),
  });
}
