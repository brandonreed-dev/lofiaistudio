import { Router } from 'express';
import { CHANNEL_PLATFORMS, defined } from '@lofiaistudio/shared';
import type {
  Channel,
  ChannelBehavior,
  ChannelPlatform,
  ChannelTestResult,
  ChannelWithStatus,
} from '@lofiaistudio/shared';
import {
  channelRelayStatus,
  channelRelayStatuses,
  channelService,
  relayFor,
  relayForChannel,
  restartChannelRelay,
  startChannelRelay,
  stopChannelRelay,
  withRelayPaused,
} from '../../services/channels/index.js';
import { createApiRouteHelpers } from './context.js';

const BEHAVIORS: ChannelBehavior[] = ['respond', 'approval', 'readonly'];

/**
 * Channel routes — mounted at `/channels`, so the public paths are
 * `/api/channels/*`.
 *
 * The bot token is write-only: it is accepted on create/update, encrypted at
 * rest, and every read returns a mask (`123456789:•••`). Confirming *which* bot a
 * token belongs to is what `POST /:id/test` is for, not the stored value.
 */
export function createChannelsRouter(): Router {
  const router = Router();
  const { respond, fail } = createApiRouteHelpers(router);

  /** The stored row (token masked) plus its live relay phase and queue size. */
  const withStatus = (channel: Channel): ChannelWithStatus => ({
    ...channelService.redacted(channel),
    relay: channelRelayStatus(channel),
    pendingApprovals: channelService.approvals(channel.id).filter((approval) => approval.status === 'pending').length,
  });

  /** Coerce a request body into the fields the service accepts. */
  const readInput = (body: Record<string, unknown>) => {
    const platform = body.platform;
    const behavior = body.behavior;
    return {
      ...defined(
        'platform',
        CHANNEL_PLATFORMS.includes(platform as ChannelPlatform) ? (platform as ChannelPlatform) : undefined,
      ),
      ...defined('name', typeof body.name === 'string' ? body.name : undefined),
      ...defined(
        'agentIds',
        Array.isArray(body.agentIds) ? body.agentIds.filter((id): id is string => typeof id === 'string') : undefined,
      ),
      ...defined(
        'behavior',
        BEHAVIORS.includes(behavior as ChannelBehavior) ? (behavior as ChannelBehavior) : undefined,
      ),
      ...defined('enabled', typeof body.enabled === 'boolean' ? body.enabled : undefined),
      ...defined('botToken', typeof body.botToken === 'string' ? body.botToken : undefined),
      ...defined('appToken', typeof body.appToken === 'string' ? body.appToken : undefined),
      ...defined('homeserverUrl', typeof body.homeserverUrl === 'string' ? body.homeserverUrl : undefined),
      ...defined('chatId', typeof body.chatId === 'string' ? body.chatId : undefined),
      ...defined('chatTitle', typeof body.chatTitle === 'string' ? body.chatTitle : undefined),
    };
  };

  // Registered before `/:id` so the literal paths are never read as an id.
  router.get('/status', (_req, res) => respond(res, channelRelayStatuses()));

  /**
   * Verify a token before it is saved — the add dialog's Test button.
   *
   * The platform decides which check runs: a Telegram token is verified with `getMe`, a Slack one
   * with `auth.test`. A platform with no relay answers honestly instead of testing nothing.
   */
  router.post('/test', async (req, res) => {
    const body = (req.body ?? {}) as { botToken?: unknown; platform?: unknown };
    const token = typeof body.botToken === 'string' ? body.botToken : '';
    const platform = CHANNEL_PLATFORMS.includes(body.platform as ChannelPlatform)
      ? (body.platform as ChannelPlatform)
      : 'telegram';
    const relay = relayFor(platform);
    if (!relay) {
      return respond(res, {
        success: false,
        code: 'unknown',
        error: `No relay for ${platform} in this build.`,
        hint: 'This platform needs a public webhook endpoint, which a loopback build cannot provide.',
      } satisfies ChannelTestResult);
    }
    respond(res, await relay.test(token));
  });

  router.get('/approvals', (req, res) => {
    const channelId = typeof req.query.channelId === 'string' ? req.query.channelId : undefined;
    respond(res, channelService.approvals(channelId));
  });

  router.post('/approvals/:id/approve', async (req, res) => {
    const body = (req.body ?? {}) as { text?: unknown };
    const text = typeof body.text === 'string' ? body.text : undefined;
    try {
      const approval = await channelService.approve(req.params.id!, text);
      if (!approval) return fail(res, 'That approval is no longer pending.', 404);
      respond(res, approval);
    } catch (error) {
      fail(res, error, 400);
    }
  });

  router.post('/approvals/:id/reject', (req, res) => {
    const approval = channelService.reject(req.params.id!);
    if (!approval) return fail(res, 'That approval is no longer pending.', 404);
    respond(res, approval);
  });

  router.get('/', (_req, res) => {
    respond(res, { channels: channelService.list().map(withStatus) });
  });

  router.post('/', (req, res) => {
    const channel = channelService.create(readInput((req.body ?? {}) as Record<string, unknown>));
    if (channel.enabled) startChannelRelay(channel.id);
    respond(res, withStatus(channel), 201);
  });

  router.put('/:id', (req, res) => {
    const channel = channelService.update(req.params.id!, readInput((req.body ?? {}) as Record<string, unknown>));
    if (!channel) return fail(res, 'Channel not found', 404);
    // Any change can alter the token, the chat or the enabled flag, so the poll
    // loop is always re-applied rather than diffed.
    restartChannelRelay(channel.id);
    respond(res, withStatus(channel));
  });

  router.delete('/:id', (req, res) => {
    const channelId = req.params.id!;
    // Stop first: an orphaned long poll would keep answering after the delete.
    stopChannelRelay(channelId);
    if (!channelService.remove(channelId)) return fail(res, 'Channel not found', 404);
    respond(res, true);
  });

  /**
   * Verify the token (or a token the caller is trying out before saving it).
   * Safe to run while polling: `getMe` is a separate call, not `getUpdates`.
   */
  router.post('/:id/test', async (req, res) => {
    const channel = channelService.get(req.params.id!);
    if (!channel) return fail(res, 'Channel not found', 404);
    const body = (req.body ?? {}) as { botToken?: unknown };
    const token = typeof body.botToken === 'string' && body.botToken.trim() ? body.botToken : undefined;
    respond(res, await channelService.test(channel, token));
  });

  /**
   * Adopt the chat the bot should answer in.
   *
   * The relay is paused for the call: Telegram allows one `getUpdates` consumer
   * per token, so polling through Discover would earn a misleading 409.
   */
  router.post('/:id/discover', async (req, res) => {
    const channelId = req.params.id!;
    const channel = channelService.get(channelId);
    if (!channel) return fail(res, 'Channel not found', 404);
    const relay = relayForChannel(channel);
    if (!relay) {
      return respond(res, {
        success: false,
        code: 'unknown',
        error: `No relay for ${channel.platform} in this build.`,
      } satisfies ChannelTestResult);
    }
    const result = await withRelayPaused(channelId, () => relay.discover(channel));
    respond(res, result);
  });

  router.get('/:id/messages', (req, res) => {
    if (!channelService.get(req.params.id!)) return fail(res, 'Channel not found', 404);
    respond(res, channelService.messages(req.params.id!));
  });

  /** Send from the UI, so the outbound path can be tested without waiting. */
  router.post('/:id/messages', async (req, res) => {
    const channel = channelService.get(req.params.id!);
    if (!channel) return fail(res, 'Channel not found', 404);
    const body = (req.body ?? {}) as { text?: unknown };
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) return fail(res, 'Nothing to send.', 400);

    try {
      await channelService.send(channel, text);
      respond(res, channelService.messages(channel.id).at(-1));
    } catch (error) {
      fail(res, error, 400);
    }
  });

  return router;
}
