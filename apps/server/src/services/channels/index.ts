/**
 * Channel services.
 *
 * The relays are wired to the service here — and only here — so a relay and the storage/agent
 * logic stay independently testable.
 *
 * One relay per platform, held in `RELAYS`. Everything that used to say "Telegram" now asks the
 * registry: `relayFor(channel.platform)` answers which relay serves a channel, and a platform with
 * no relay answers `undefined` rather than pretending a poll loop exists.
 */

import type { AdapterRegistry } from '../../adapters/index.js';
import type { Channel, ChannelPlatform, ChannelRelayStatus } from '@lofiaistudio/shared';
import { channelService } from './channelService.js';
import type { ChannelRelay, ChannelRelayHost } from './relay.js';
import { TelegramRelay } from './telegramRelay.js';
import { SlackRelay, type SlackRelayHost } from './slackRelay.js';
import { DiscordRelay } from './discordRelay.js';
import { MatrixRelay } from './matrixRelay.js';

export { channelService, ChannelService, maskBotToken, isMaskedToken } from './channelService.js';
export type { ChannelInput, ChannelServiceConfig } from './channelService.js';
export { BaseChannelRelay, DEFAULT_BASE_BACKOFF_MS, DEFAULT_MAX_BACKOFF_MS, DEFAULT_JITTER_RATIO } from './relay.js';
export type {
  ChannelRelay,
  ChannelRelayHost,
  ChannelTransport,
  InboundMessage,
  RelayOptions,
  RelaySession,
} from './relay.js';
export { TelegramRelay, toInbound } from './telegramRelay.js';
export { SlackRelay } from './slackRelay.js';
export { DiscordRelay, DISCORD_INTENTS, toInbound as toDiscordInbound } from './discordRelay.js';
export { DISCORD_ERROR_HINTS, DiscordApiError, createDiscordClient, DISCORD_OP } from './discordClient.js';
export type { DiscordApi, DiscordIdentity, DiscordInboundMessage, DiscordSocket } from './discordClient.js';
export { MatrixRelay } from './matrixRelay.js';
export { MATRIX_ERROR_HINTS, MatrixApiError, createMatrixClient, readSync } from './matrixClient.js';
export type { MatrixApi, MatrixIdentity, MatrixInboundMessage, MatrixSyncResult } from './matrixClient.js';
export type { SlackRelayHost, SlackRelayOptions } from './slackRelay.js';
export { SlackApiError, SLACK_ERROR_HINTS, createSlackClient } from './slackClient.js';
export type { SlackApi, SlackIdentity, SlackSocket } from './slackClient.js';
export type { RelayHost, TelegramRelayOptions } from './telegramRelay.js';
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

/**
 * The host every relay talks to: the service, behind the contract.
 *
 * A factory rather than an inline object literal so the wiring itself is testable — each callback
 * here is one line of policy ("a null error clears it", "the app token is decrypted on demand"),
 * and untested policy in a factory is where a secret leaks.
 */
export function createTelegramRelayHost(): ChannelRelayHost {
  return {
    getChannel: (channelId) => channelService.get(channelId),
    saveChannel: (channelId, patch) => void channelService.patch(channelId, patch),
    setChannelError: (channelId, message) => {
      if (message === null) channelService.clearError(channelId);
      else channelService.patch(channelId, { lastError: message });
    },
    resolveToken: (channel) => channelService.resolveToken(channel),
    handleInbound: (channel, message, transport) => channelService.handleInbound(channel, message, transport),
  };
}

/** The one Telegram relay, reading and writing through the service. */
export const telegramRelay = new TelegramRelay(createTelegramRelayHost(), {
  testToken: (token) => channelService.testToken(token),
  // The same client factory the service uses, so one `configure({ createApi })` reaches both.
  createClient: (token) => channelService.apiFor(token),
});

/** Slack's host: the same storage, plus its second secret. */
export function createSlackRelayHost(): SlackRelayHost {
  return {
    ...createTelegramRelayHost(),
    resolveAppToken: (channel) => channelService.resolveAppToken(channel),
  };
}

/** The one Slack relay: Socket Mode, two tokens, one websocket per channel. */
export const slackRelay = new SlackRelay(createSlackRelayHost());

/** Discord's host: the same storage, and the Gateway does the rest. */
export const discordRelay = new DiscordRelay(createTelegramRelayHost());

/** Matrix's host: the same storage; its homeserver URL rides on the channel row. */
export const matrixRelay = new MatrixRelay(createTelegramRelayHost());

/** Every relay this build ships, by platform. A platform absent here has no relay. */
export const RELAYS: Partial<Record<ChannelPlatform, ChannelRelay>> = {
  telegram: telegramRelay,
  slack: slackRelay,
  discord: discordRelay,
  matrix: matrixRelay,
};

/** The relay that serves a platform, or `undefined` when this build has none. */
export function relayFor(platform: ChannelPlatform): ChannelRelay | undefined {
  return RELAYS[platform];
}

/** The relay that serves a channel. */
export function relayForChannel(channel: Channel): ChannelRelay | undefined {
  return relayFor(channel.platform);
}

/** Begin a channel's relay. A platform with no relay is left stopped, which is the truth. */
export function startChannelRelay(channelId: string): void {
  const channel = channelService.get(channelId);
  if (!channel) return;
  relayForChannel(channel)?.start(channelId);
}

/** Re-apply a channel's (possibly changed) settings to its relay. */
export function restartChannelRelay(channelId: string): void {
  const channel = channelService.get(channelId);
  if (!channel) return;
  relayForChannel(channel)?.restart(channelId);
}

export function stopChannelRelay(channelId: string): void {
  const channel = channelService.get(channelId);
  if (!channel) {
    // The row may already be gone (a delete calls this first), so every relay is asked.
    for (const relay of Object.values(RELAYS)) relay?.stop(channelId);
    return;
  }
  relayForChannel(channel)?.stop(channelId);
}

/** Every live relay's status, across platforms. */
export function channelRelayStatuses(): ChannelRelayStatus[] {
  return Object.values(RELAYS).flatMap((relay) => relay?.statuses() ?? []);
}

/** One channel's live status, or a synthetic "stopped" when no relay serves it. */
export function channelRelayStatus(channel: Channel): ChannelRelayStatus {
  return relayForChannel(channel)?.status(channel.id) ?? { channelId: channel.id, phase: 'stopped', attempts: 0 };
}

/**
 * Start every enabled channel its relay can serve. Called once when the server starts, after
 * `listen()`, so a slow connection cannot delay the API.
 */
export function startAllChannelRelays(registry: AdapterRegistry, options: { defaultModel?: string } = {}): void {
  channelService.configure(registry, {
    ...options,
    // An approved draft leaves through the channel's own platform.
    sendReply: async (channel, chatId, text) => {
      const relay = relayForChannel(channel);
      if (!relay) throw new Error(`No relay for ${channel.platform} channels in this build.`);
      await relay.send(channel, chatId, text);
      return {};
    },
  });
  for (const channel of channelService.list()) {
    if (!channel.enabled) continue;
    relayForChannel(channel)?.start(channel.id);
  }
}

/** Tear every relay down, aborting any in-flight connection. */
export function stopAllChannelRelays(): void {
  for (const relay of Object.values(RELAYS)) relay?.stopAll();
}

/**
 * Run `fn` with the channel's relay paused.
 *
 * `test` is safe to run alongside a live relay, but `discover` opens a second consumer on the same
 * credential — Telegram allows exactly one `getUpdates` consumer per token, so it has to have the
 * bot to itself or it earns a 409 that reads like a broken token. Matrix and Slack have the same
 * shape: a second sync would steal events from the first.
 */
export async function withRelayPaused<T>(channelId: string, fn: () => Promise<T>): Promise<T> {
  const channel = channelService.get(channelId);
  const relay = channel ? relayForChannel(channel) : undefined;
  const wasLive = relay?.status(channelId) !== undefined;
  if (relay && wasLive) relay.stop(channelId);
  try {
    return await fn();
  } finally {
    if (relay && wasLive) relay.start(channelId);
  }
}
