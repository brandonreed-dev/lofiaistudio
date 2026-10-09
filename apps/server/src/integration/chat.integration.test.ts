import express, { type Router } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { cleanupIsolatedStore } from '../test-utils/cleanupStore.js';
import { apiRequest } from '../test-utils/transportAuth.js';

/**
 * Integration tests for the chat session/message CRUD + search API.
 * The db persists under a throwaway config dir, seeded via env before the
 * router module (and its db import) is loaded.
 */
describe('Chat API integration (createChatRouter)', () => {
  let app: express.Express;
  let root: string;
  let createChatRouter: () => Router;

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'localai-chat-test-'));
    process.env.LOFIAISTUDIO_CONFIG_DIR = root;
    ({ createChatRouter } = await import('../routes/api/chat.js'));

    app = express();
    app.use(express.json());
    app.use('/api/chat', createChatRouter());
  });

  afterAll(async () => {
    await cleanupIsolatedStore(root);
  });

  it('creates, lists, and fetches sessions', async () => {
    const created = await apiRequest(app)
      .post('/api/chat/sessions')
      .send({ id: 's1', name: 'Test chat' })
      .expect(201);
    expect(created.body.data).toMatchObject({ id: 's1', name: 'Test chat' });

    const list = await apiRequest(app).get('/api/chat/sessions').expect(200);
    expect(list.body.data).toContainEqual(expect.objectContaining({ id: 's1' }));

    const single = await apiRequest(app).get('/api/chat/sessions/s1').expect(200);
    expect(single.body.data.id).toBe('s1');
  });

  it('adds messages and tracks the session message count', async () => {
    await apiRequest(app)
      .post('/api/chat/sessions/s1/messages')
      .send({ id: 'm1', role: 'user', content: 'Hello', timestamp: '2026-01-01T00:00:00.000Z' })
      .expect(201);
    await apiRequest(app)
      .post('/api/chat/sessions/s1/messages')
      .send({ id: 'm2', role: 'assistant', content: 'Hi there', timestamp: '2026-01-01T00:01:00.000Z' })
      .expect(201);

    const messages = await apiRequest(app).get('/api/chat/sessions/s1/messages').expect(200);
    expect(messages.body.data.map((m: { id: string }) => m.id)).toEqual(['m1', 'm2']);

    const session = await apiRequest(app).get('/api/chat/sessions/s1').expect(200);
    expect(session.body.data.messageCount).toBe(2);
  });

  it('updates a message (edit) and persists it', async () => {
    const put = await apiRequest(app)
      .put('/api/chat/sessions/s1/messages/m1')
      .send({ content: 'Hello (edited)', edited: true })
      .expect(200);
    expect(put.body.data).toMatchObject({ id: 'm1', content: 'Hello (edited)', edited: true });

    const messages = await apiRequest(app).get('/api/chat/sessions/s1/messages').expect(200);
    expect(messages.body.data.find((m: { id: string }) => m.id === 'm1').content).toBe('Hello (edited)');
  });

  it('404s when updating or deleting an unknown message', async () => {
    await apiRequest(app).put('/api/chat/sessions/s1/messages/ghost').send({ content: 'x' }).expect(404);
    await apiRequest(app).delete('/api/chat/sessions/s1/messages/ghost').expect(404);
  });

  it('deletes a message and decrements the session count', async () => {
    await apiRequest(app).delete('/api/chat/sessions/s1/messages/m2').expect(200);

    const messages = await apiRequest(app).get('/api/chat/sessions/s1/messages').expect(200);
    expect(messages.body.data.map((m: { id: string }) => m.id)).toEqual(['m1']);

    const session = await apiRequest(app).get('/api/chat/sessions/s1').expect(200);
    expect(session.body.data.messageCount).toBe(1);
  });

  it('searches by content and narrows by sessionId', async () => {
    await apiRequest(app)
      .post('/api/chat/sessions')
      .send({ id: 's2', name: 'Other chat' })
      .expect(201);
    await apiRequest(app)
      .post('/api/chat/sessions/s2/messages')
      .send({ id: 'm3', role: 'user', content: 'special pineapple', timestamp: '2026-01-02T00:00:00.000Z' })
      .expect(201);

    const all = await apiRequest(app).get('/api/chat/search?q=pineapple').expect(200);
    expect(all.body.data.map((m: { id: string }) => m.id)).toEqual(['m3']);

    const narrowed = await apiRequest(app)
      .get('/api/chat/search?q=special&sessionId=s99')
      .expect(200);
    expect(narrowed.body.data).toEqual([]);
  });
});
