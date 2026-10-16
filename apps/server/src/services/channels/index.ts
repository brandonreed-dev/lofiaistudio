/**
 * Channel services.
 *
 * The relay is wired to the service here — and only here — so the poll loop and
 * the storage/agent logic stay independently testable.
 */

import type { AdapterRegistry } from '../../adapters/index.js';
import { channelService } from './channelService.js';
import { TelegramRelay } from './telegramRelay.js';

export { channelService, ChannelService, maskBotToken, isMaskedToken } from './channelService.js';
export type { ChannelInput, ChannelServiceConfig } from './channelService.js';
export { TelegramRelay } from './telegramRelay.js';
export type { RelayHost, RelayOptions } from './telegramRelay.js';
export {
  createTelegramClient,
  TelegramAbortError,
  TelegramApiError,
  TELEGRAM_ERROR_HINTS,
  parseUpdates,
} from './telegramClient.js';
export type { TelegramApi, TelegramBotInfo, TelegramInboundMessage } from './telegramClient.js';
export { handleInboundMessage } from './channelInbound.js';
export type { ChannelInboundDeps } from './channelInbound.js';
export { runChannelAgent, resolveChannelAgent } from './channelAgentRunner.js';
export type { ChannelAgentRunnerDeps, ChannelTurn } from './channelAgentRunner.js';

/** The one relay, reading and writing through the service. */
export const telegramRelay = new TelegramRelay({
  getChannel: (channelId) => channelService.get(channelId),
  saveChannel: (channelId, patch) => channelService.patch(channelId, patch),
  setChannelError: (channelId, message) => {
    if (message === null) channelService.clearError(channelId);
    else channelService.patch(channelId, { lastError: message });
  },
  resolveToken: (channel) => channelService.resolveToken(channel),
  handleInbound: (channel, message, api) => channelService.handleInbound(channel, message, api),
});

/** Begin polling one channel. */
export function startChannelRelay(channelId: string): void {
  telegramRelay.watch(channelId);
}

/** Re-apply a channel's (possibly changed) settings to the poll loop. */
export function restartChannelRelay(channelId: string): void {
  telegramRelay.restart(channelId);
}

export function stopChannelRelay(channelId: string): void {
  telegramRelay.stop(channelId);
}

/**
 * Poll every enabled Telegram channel. Called once when the server starts, after
 * `listen()`, so a slow connection cannot delay the API.
 */
export function startAllChannelRelays(registry: AdapterRegistry, options: { defaultModel?: string } = {}): void {
  channelService.configure(registry, options);
  for (const channel of channelService.list()) {
    if (channel.platform !== 'telegram') continue;
    if (!channel.enabled) continue;
    telegramRelay.watch(channel.id);
  }
}

/** Tear every poll loop down, aborting the in-flight long poll. */
export function stopAllChannelRelays(): void {
  telegramRelay.stopAll();
}

/**
 * Run `fn` with the channel's relay paused.
 *
 * `test` is safe to run alongside polling, but `discover` calls `getUpdates`,
 * and Telegram allows exactly one consumer per token — so it has to have the bot
 * to itself or it earns a 409 that reads like a broken token.
 */
export async function withRelayPaused<T>(channelId: string, fn: () => Promise<T>): Promise<T> {
  const wasLive = telegramRelay.status(channelId) !== undefined;
  if (wasLive) telegramRelay.stop(channelId);
  try {
    return await fn();
  } finally {
    if (wasLive) telegramRelay.watch(channelId);
  }
}
