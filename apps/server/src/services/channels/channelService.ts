/**
 * channelService.ts
 *
 * Everything a channel needs that is not the poll loop: storage, token handling,
 * the connection test, chat discovery, incoming-message handling, manual sends
 * and the approval queue.
 *
 * Token handling is the part worth being careful about. The bot token is a
 * password: it is stored with `encrypt()` (AES-256-GCM via `KeyProvider`) and a
 * read returns only the **bot id** plus a mask — the id is public, the secret
 * half never leaves the server.
 */

import { v4 as uuidv4 } from 'uuid';
import { defined } from '@lofiaistudio/shared';
import type { Channel, ChannelApproval, ChannelMessage, ChannelTestResult } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import {
  agentRepository,
  channelApprovalRepository,
  channelMessageRepository,
  channelRepository,
} from '../repositories/index.js';
import { decrypt, encrypt } from '../cloudKeys.js';
import { createTelegramClient, TelegramApiError, TELEGRAM_ERROR_HINTS, type TelegramApi } from './telegramClient.js';
import { handleInboundMessage } from './channelInbound.js';
import type { ChannelTransport, InboundMessage } from './relay.js';
import { runChannelAgent } from './channelAgentRunner.js';

/** Fields the API may write; everything else is server-owned. */
export interface ChannelInput {
  platform?: Channel['platform'];
  name?: string;
  agentIds?: string[];
  behavior?: Channel['behavior'];
  enabled?: boolean;
  /** Plaintext token, or the mask echoed back from a previous read. */
  botToken?: string;
  /** Slack's app-level token (`xapp-…`), same rules as `botToken`. */
  appToken?: string;
  /** Matrix's homeserver URL. Stored in the clear: it is an address, not a secret. */
  homeserverUrl?: string;
  chatId?: string;
  chatTitle?: string;
}

export interface ChannelServiceConfig {
  /** Overridable so tests never touch the network. */
  createApi?: (token: string) => TelegramApi;
  /**
   * How an approved draft is sent. Wired to the channel's relay in `index.ts`, so a Slack draft
   * goes out over Slack; the Telegram default keeps this service usable on its own.
   */
  sendReply?: (channel: Channel, chatId: string, text: string) => Promise<{ messageId?: string | number }>;
  /** Model used when the channel's agent names none. */
  defaultModel?: string;
}

/**
 * Mask a credential down to what is safe to show.
 *
 * Telegram's token is `<bot id>:<secret>`, and the id half is public — it is in every t.me link —
 * so keeping it makes a row identifiable. Every other platform's token is one opaque string
 * (`xoxb-…`, an `MTIz…` Discord token, a Matrix `syt_…`), so only a short prefix is kept.
 *
 * The old version appended `:•••` unconditionally, which for a token with **no colon** returned the
 * whole secret followed by a mask — a Slack token would have been handed straight back to the
 * browser.
 */
export function maskBotToken(token: string): string {
  // Masking a mask is a no-op, so echoing one back cannot double up on the bullets.
  if (token.includes('•••')) return token;
  const [head, ...rest] = token.split(':');
  if (!head) return '•••';
  if (rest.length > 0) return `${head}:•••`;
  return `${head.slice(0, 5)}•••`;
}

/** True when a value came back to us as a mask rather than a real token. */
export function isMaskedToken(value: string): boolean {
  // Telegram tokens are `digits:base64ish`; they never contain a bullet.
  return value.includes('•••');
}

export class ChannelService {
  private registry: AdapterRegistry | null = null;
  private createApi: (token: string) => TelegramApi = (token) => createTelegramClient({ token });
  private sendReply?: (channel: Channel, chatId: string, text: string) => Promise<{ messageId?: string | number }>;
  private defaultModel?: string;

  configure(registry: AdapterRegistry, config: ChannelServiceConfig = {}): void {
    this.registry = registry;
    if (config.createApi) this.createApi = config.createApi;
    if (config.sendReply) this.sendReply = config.sendReply;
    if (config.defaultModel !== undefined) this.defaultModel = config.defaultModel;
  }

  // ── Storage ──

  list(): Channel[] {
    return channelRepository.list();
  }

  get(channelId: string): Channel | null {
    return channelRepository.list().find((channel) => channel.id === channelId) ?? null;
  }

  /**
   * The Telegram client this service was configured with.
   *
   * Public so the relay can be handed the same factory: one `configure({ createApi })` then points
   * both the service's own calls and the module-level relay at the same transport, which is what
   * lets a test script Telegram once instead of twice.
   */
  apiFor(token: string): TelegramApi {
    return this.createApi(token);
  }

  /** The stored ciphertext, decrypted back to the bot token (`''` when none). */
  resolveToken(channel: Channel): string {
    return channel.botToken ? decrypt(channel.botToken) : '';
  }

  /** Slack's app-level token, decrypted (`''` when none). */
  resolveAppToken(channel: Channel): string {
    return channel.appToken ? decrypt(channel.appToken) : '';
  }

  /** A channel with its secret half replaced by a mask, safe to send to a client. */
  redacted(channel: Channel): Channel {
    const token = this.resolveToken(channel);
    const app = this.resolveAppToken(channel);
    // Drop the ciphertext entirely; a client never needs it.
    const { botToken: _secret, appToken: _appSecret, ...rest } = channel;
    return {
      ...rest,
      ...defined('botToken', token ? maskBotToken(token) : undefined),
      // `xapp-…` has no id half, so only the prefix is shown.
      ...defined('appToken', app ? `${app.slice(0, 5)}•••` : undefined),
    };
  }

  create(input: ChannelInput): Channel {
    const now = new Date().toISOString();
    const candidate = input.botToken?.trim() ?? '';
    const token = candidate && !isMaskedToken(candidate) ? candidate : '';
    const appCandidate = input.appToken?.trim() ?? '';
    const appToken = appCandidate && !isMaskedToken(appCandidate) ? appCandidate : '';
    const channel: Channel = {
      id: uuidv4(),
      platform: input.platform ?? 'telegram',
      name: input.name?.trim() || 'New channel',
      workspace: 'Not connected',
      agentIds: input.agentIds ?? [],
      behavior: input.behavior ?? 'approval',
      enabled: input.enabled ?? false,
      ...defined('botToken', token ? encrypt(token) : undefined),
      ...defined('appToken', appToken ? encrypt(appToken) : undefined),
      ...defined('homeserverUrl', input.homeserverUrl?.trim() || undefined),
      ...defined('chatId', input.chatId),
      ...defined('chatTitle', input.chatTitle),
      createdAt: now,
      updatedAt: now,
    };
    return channelRepository.add(channel);
  }

  /** Patch a channel. A real token replaces the stored one; a mask leaves it be. */
  update(channelId: string, input: ChannelInput): Channel | null {
    const patch: Partial<Channel> = { updatedAt: new Date().toISOString() };
    if (input.name !== undefined) patch.name = input.name.trim() || 'New channel';
    if (input.agentIds !== undefined) patch.agentIds = input.agentIds;
    if (input.behavior !== undefined) patch.behavior = input.behavior;
    if (input.enabled !== undefined) patch.enabled = input.enabled;
    if (input.platform !== undefined) patch.platform = input.platform;
    if (input.chatId !== undefined) patch.chatId = input.chatId;
    if (input.chatTitle !== undefined) patch.chatTitle = input.chatTitle;
    if (input.botToken !== undefined) {
      const candidate = input.botToken.trim();
      if (!isMaskedToken(candidate)) patch.botToken = candidate ? encrypt(candidate) : '';
    }
    if (input.appToken !== undefined) {
      const candidate = input.appToken.trim();
      if (!isMaskedToken(candidate)) patch.appToken = candidate ? encrypt(candidate) : '';
    }
    if (input.homeserverUrl !== undefined) patch.homeserverUrl = input.homeserverUrl.trim();
    return channelRepository.update(channelId, patch) ?? null;
  }

  /** Server-owned fields (workspace, watermark, timestamps) the API never writes. */
  patch(channelId: string, patch: Partial<Channel>): void {
    channelRepository.update(channelId, patch);
  }

  /** Clear the transport error by rewriting the row without the key. */
  clearError(channelId: string): void {
    const channel = this.get(channelId);
    if (!channel || channel.lastError === undefined) return;
    const { lastError: _dropped, ...rest } = channel;
    channelRepository.replace(this.list().map((entry) => (entry.id === channelId ? (rest as Channel) : entry)));
  }

  remove(channelId: string): boolean {
    return channelRepository.remove(channelId);
  }

  // ── Transcript & approvals ──

  messages(channelId: string): ChannelMessage[] {
    return channelMessageRepository.list().filter((message) => message.channelId === channelId);
  }

  appendMessage(input: Omit<ChannelMessage, 'id' | 'timestamp'> & { timestamp?: string }): ChannelMessage {
    return channelMessageRepository.add({
      ...input,
      id: uuidv4(),
      timestamp: input.timestamp ?? new Date().toISOString(),
    });
  }

  approvals(channelId?: string): ChannelApproval[] {
    const all = channelApprovalRepository.list();
    return (channelId ? all.filter((approval) => approval.channelId === channelId) : all).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  // ── Connection ──

  /** Turn a thrown error into the shape the test/discover endpoints return. */
  private failure(error: unknown): ChannelTestResult {
    if (error instanceof TelegramApiError) {
      return { success: false, code: error.code, error: error.message, hint: TELEGRAM_ERROR_HINTS[error.code] };
    }
    return {
      success: false,
      code: 'unknown',
      error: error instanceof Error ? error.message : String(error),
      hint: TELEGRAM_ERROR_HINTS.unknown,
    };
  }

  /** A token to talk to Telegram with, or a result explaining why there is none. */
  private tokenFor(channel: Channel, override?: string): { token: string } | { result: ChannelTestResult } {
    const token = override?.trim() || this.resolveToken(channel);
    if (!token) {
      return {
        result: {
          success: false,
          code: 'invalid-token',
          error: 'No bot token saved for this channel.',
          hint: 'Paste the token @BotFather gave you, then test again.',
        },
      };
    }
    return { token };
  }

  /**
   * Verify the token by asking Telegram who the bot is.
   *
   * Returns a result instead of throwing: every failure here is expected input
   * the UI has to render, not an exception.
   */
  async test(channel: Channel, overrideToken?: string): Promise<ChannelTestResult> {
    const resolved = this.tokenFor(channel, overrideToken);
    if ('result' in resolved) return resolved.result;

    try {
      const me = await this.createApi(resolved.token).getMe();
      const identity = me.username ? `@${me.username}` : me.firstName || 'connected';
      return {
        success: true,
        identity,
        ...defined('chatId', channel.chatId),
        ...defined('chatTitle', channel.chatTitle),
      };
    } catch (error) {
      return this.failure(error);
    }
  }

  /**
   * Verify a token that has not been saved yet.
   *
   * The add dialog tests before it saves, so a typo never leaves a channel
   * behind; this is the same `getMe` check as {@link test}, without a channel.
   */
  async testToken(botToken: string): Promise<ChannelTestResult> {
    const token = botToken.trim();
    if (!token) {
      return {
        success: false,
        code: 'invalid-token',
        error: 'Paste the bot token first.',
        hint: TELEGRAM_ERROR_HINTS['invalid-token'],
      };
    }
    try {
      const me = await this.createApi(token).getMe();
      return { success: true, identity: me.username ? `@${me.username}` : me.firstName || 'connected' };
    } catch (error) {
      return this.failure(error);
    }
  }

  /**
   * Find the chat to answer in.
   *
   * Telegram will not let a bot open a conversation, so the user messages the bot
   * first and this reads that pending update. The watermark is deliberately
   * **not** advanced, so the relay still answers that first message.
   *
   * The caller must pause the relay first: Telegram allows one `getUpdates`
   * consumer per token, so discovering while polling earns a 409.
   */
  async discover(channel: Channel): Promise<ChannelTestResult> {
    const resolved = this.tokenFor(channel);
    if ('result' in resolved) return resolved.result;

    try {
      const api = this.createApi(resolved.token);
      const me = await api.getMe();
      const updates = await api.getUpdates(0, 0);
      const latest = updates[updates.length - 1];
      if (!latest) {
        return {
          success: false,
          code: 'chat-not-found',
          error: 'No messages waiting for this bot.',
          hint: 'Open Telegram, send your bot a message, then run Discover again.',
        };
      }
      const identity = me.username ? `@${me.username}` : me.firstName || 'connected';
      this.patch(channel.id, { chatId: latest.chatId, chatTitle: latest.chatTitle, workspace: identity });
      return { success: true, identity, chatId: latest.chatId, chatTitle: latest.chatTitle };
    } catch (error) {
      return this.failure(error);
    }
  }

  // ── Incoming, sending, approvals ──

  /** Record an inbound message and act on it per the channel's behaviour. */
  async handleInbound(channel: Channel, message: InboundMessage, transport: ChannelTransport): Promise<void> {
    await handleInboundMessage(
      {
        listMessages: (channelId) => this.messages(channelId),
        addMessage: (entry) => void channelMessageRepository.add(entry),
        updateChannel: (channelId, patch) => this.patch(channelId, patch),
        addApproval: (approval) => void channelApprovalRepository.add(approval),
        now: () => new Date().toISOString(),
        newId: () => uuidv4(),
        runAgent: (target, prompt) => {
          // The transcript already ends with the inbound message, so the prompt
          // is only used if that row somehow is not there.
          const history = this.messages(target.id).map((entry) => ({ role: entry.role, content: entry.content }));
          const conversation = history.length > 0 ? history : [{ role: 'user' as const, content: prompt }];
          return runChannelAgent(
            {
              getAgent: (agentId) => agentRepository.list().find((agent) => agent.id === agentId) ?? null,
              registry: this.requireRegistry(),
              ...defined('defaultModel', this.defaultModel),
            },
            target,
            conversation,
          );
        },
      },
      channel,
      message,
      transport,
    );
  }

  /** Send a message from the UI and record it as outbound traffic. */
  async send(channel: Channel, text: string): Promise<void> {
    if (!channel.chatId) {
      throw new Error('No chat discovered yet. Message the bot in Telegram, then run Discover.');
    }
    const sent = await this.sendVia(channel, channel.chatId, text);
    this.appendMessage({
      channelId: channel.id,
      role: 'assistant',
      direction: 'out',
      content: text,
      ...defined('platformMessageId', sent.messageId ? String(sent.messageId) : undefined),
    });
    this.patch(channel.id, { lastMessageAt: new Date().toISOString() });
  }

  /**
   * Send text through the channel's own transport.
   *
   * `index.ts` wires this to the platform's relay, so a Slack draft leaves over Slack and a Matrix
   * one over Matrix. Without that wiring (a bare service in a test) it falls back to the Telegram
   * API, which is what this service was written for.
   */
  private async sendVia(channel: Channel, chatId: string, text: string): Promise<{ messageId?: string | number }> {
    if (this.sendReply) return this.sendReply(channel, chatId, text);
    const token = this.resolveToken(channel);
    if (!token) throw new Error('No bot token saved for this channel.');
    return this.createApi(token).sendMessage(chatId, text);
  }

  /** Approve a held draft, optionally with edited wording. */
  async approve(approvalId: string, textOverride?: string): Promise<ChannelApproval | null> {
    const approval = channelApprovalRepository.list().find((entry) => entry.id === approvalId);
    if (!approval || approval.status !== 'pending') return null;
    const channel = this.get(approval.channelId);
    if (!channel) return null;

    const text = textOverride?.trim() || approval.draftReply;
    const token = this.resolveToken(channel);
    if (!token) throw new Error('No bot token saved for this channel.');

    const sent = await this.sendVia(channel, approval.chatId, text);
    this.appendMessage({
      channelId: channel.id,
      role: 'assistant',
      direction: 'out',
      content: text,
      ...defined('platformMessageId', sent.messageId ? String(sent.messageId) : undefined),
    });
    return (
      channelApprovalRepository.update(approvalId, {
        status: 'approved',
        draftReply: text,
        resolvedAt: new Date().toISOString(),
      }) ?? null
    );
  }

  /** Drop a held draft without sending it. */
  reject(approvalId: string): ChannelApproval | null {
    const approval = channelApprovalRepository.list().find((entry) => entry.id === approvalId);
    if (!approval || approval.status !== 'pending') return null;
    return (
      channelApprovalRepository.update(approvalId, {
        status: 'rejected',
        resolvedAt: new Date().toISOString(),
      }) ?? null
    );
  }

  private requireRegistry(): AdapterRegistry {
    if (!this.registry) throw new Error('Channel service was not configured with an adapter registry.');
    return this.registry;
  }
}

export const channelService = new ChannelService();
