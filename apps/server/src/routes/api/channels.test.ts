import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * The channel control surface.
 *
 * Relays are long-lived network loops, so they are stubbed here — what this suite is about is the
 * *route contract* around them, and three rules matter most:
 *
 * 1. **the token is write-only.** Every read returns a mask, and re-posting a mask on update must not
 *    overwrite the stored token — a UI that round-trips a row would otherwise destroy the secret.
 * 2. **the relay follows the row.** Creating an enabled channel starts it; deleting stops it *first*,
 *    because an orphaned long poll would keep answering after the delete replied.
 * 3. **an invalid enum is dropped, never coerced.** A `platform` outside the shared list is discarded
 *    by the route rather than passed through.
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-channels-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;
process.env.LOFIAISTUDIO_BUNDLE_DIR = '';

const relays = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(), restart: vi.fn() }));

vi.mock('../../services/channels/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/channels/index.js')>();
  return {
    ...actual,
    startChannelRelay: relays.start,
    stopChannelRelay: relays.stop,
    restartChannelRelay: relays.restart,
    channelRelayStatus: () => ({ phase: 'idle', queue: 0 }),
    channelRelayStatuses: () => [],
  };
});

const { createChannelsRouter } = await import('./channels.js');
const { channelService } = await import('../../services/channels/index.js');
const { channelRepository, channelApprovalRepository } = await import('../../services/repositories/index.js');

let app: Express;

beforeAll(() => {
  app = express();
  app.use(express.json());
  app.use('/api/channels', createChannelsRouter());
});

beforeEach(() => {
  channelRepository.replace([]);
  channelApprovalRepository.replace([]);
  relays.start.mockClear();
  relays.stop.mockClear();
  relays.restart.mockClear();
});

afterAll(async () => {
  await cleanupIsolatedStore(configDir);
});

describe('POST /api/channels', () => {
  it('stores the token, answers a mask, and starts the relay when enabled', async () => {
    const res = await apiRequest(app)
      .post('/api/channels')
      .send({ platform: 'telegram', name: 'Brandon DM', botToken: '123456789:AAH-secret', enabled: true })
      .expect(201);

    // Never the secret: the mask keeps enough to identify the bot.
    expect(res.body.data.botToken).toBe('123456789:•••');
    expect(JSON.stringify(res.body)).not.toContain('AAH-secret');
    expect(relays.start).toHaveBeenCalledTimes(1);
  });

  it('leaves the relay alone when the channel is created disabled', async () => {
    await apiRequest(app)
      .post('/api/channels')
      .send({ platform: 'telegram', name: 'Off', botToken: '1:secret', enabled: false })
      .expect(201);

    expect(relays.start).not.toHaveBeenCalled();
  });

  it('drops an unknown platform rather than storing it', async () => {
    // The route filters against the shared list, so the service's own default applies. The point is
    // that 'myspace' is *never* the stored value.
    const res = await apiRequest(app)
      .post('/api/channels')
      .send({ platform: 'myspace', name: 'Nowhere', botToken: '1:secret' })
      .expect(201);

    expect(res.body.data.platform).not.toBe('myspace');
    expect(res.body.data.name).toBe('Nowhere');
  });
});

describe('PUT /api/channels/:id', () => {
  it('keeps the stored token when the client posts back the mask', async () => {
    const created = await apiRequest(app)
      .post('/api/channels')
      .send({ platform: 'telegram', name: 'Brandon DM', botToken: '123456789:AAH-secret', enabled: false })
      .expect(201);
    const id = created.body.data.id as string;

    await apiRequest(app).put(`/api/channels/${id}`).send({ botToken: '123456789:•••' }).expect(200);

    // The mask is a display value, not a credential: it must not become the stored secret.
    const stored = channelService.get(id);
    expect(stored).not.toBeNull();
    expect(stored?.botToken).not.toBe('123456789:•••');
    expect(channelService.redacted(stored!).botToken).toBe('123456789:•••');
  });

  it('re-applies the relay on any change, because the token, chat and flag can all move', async () => {
    const created = await apiRequest(app)
      .post('/api/channels')
      .send({ platform: 'telegram', name: 'C', botToken: '1:secret', enabled: false })
      .expect(201);

    await apiRequest(app).put(`/api/channels/${created.body.data.id}`).send({ behavior: 'readonly' }).expect(200);

    expect(relays.restart).toHaveBeenCalledTimes(1);
  });

  it('answers 404 for an id nothing holds', async () => {
    await apiRequest(app).put('/api/channels/absent').send({ name: 'x' }).expect(404);
  });
});

describe('DELETE /api/channels/:id', () => {
  it('stops the relay before removing the row', async () => {
    const created = await apiRequest(app)
      .post('/api/channels')
      .send({ platform: 'telegram', name: 'C', botToken: '1:secret', enabled: true })
      .expect(201);
    const id = created.body.data.id as string;

    await apiRequest(app).delete(`/api/channels/${id}`).expect(200);

    // An orphaned long poll would keep answering after the delete.
    expect(relays.stop).toHaveBeenCalledWith(id);
    expect(channelService.get(id)).toBeNull();
  });

  it('answers 404 when the id is already gone, and still stops the relay', async () => {
    await apiRequest(app).delete('/api/channels/absent').expect(404);
    expect(relays.stop).toHaveBeenCalledWith('absent');
  });
});

describe('GET /api/channels', () => {
  it('never lists a token, and counts only the pending approvals', async () => {
    const created = await apiRequest(app)
      .post('/api/channels')
      .send({ platform: 'telegram', name: 'C', botToken: '123456789:AAH-secret', enabled: false })
      .expect(201);
    const channelId = created.body.data.id as string;

    channelApprovalRepository.replace([
      {
        id: 'approval-1',
        channelId,
        chatId: '42',
        inboundText: 'deploy?',
        draftReply: 'sure',
        status: 'pending',
        createdAt: '2026-11-06T10:00:00.000Z',
      },
      {
        id: 'approval-2',
        channelId,
        chatId: '42',
        inboundText: 'old',
        draftReply: 'sent',
        status: 'approved',
        createdAt: '2026-11-05T10:00:00.000Z',
        resolvedAt: '2026-11-05T10:01:00.000Z',
      },
    ] as never);

    const res = await apiRequest(app).get('/api/channels').expect(200);

    expect(JSON.stringify(res.body)).not.toContain('AAH-secret');
    // Resolved approvals are history, not a queue.
    expect((res.body.data.channels as Array<{ pendingApprovals: number }>)[0]?.pendingApprovals).toBe(1);
  });
});
