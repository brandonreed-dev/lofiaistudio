import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the chat session, message, search and summarization routes.
 *
 * It had no unit test file — the 72% it showed came entirely from
 * `integration/chat.integration.test.ts`, which drives the message paths. What that
 * leaves uncovered is the session CRUD, the search endpoint, the summarize guards and
 * the whole folder router, which is what this file covers.
 */
let createChatRouter: typeof import('./chat.js').createChatRouter;
let createFolderRouter: typeof import('./chat.js').createFolderRouter;
let repos: typeof import('../../services/repositories/index.js');
let root: string;

/** A chat-capable adapter; `chat` is what `asChatCapable` looks for. */
function chatAdapter(reply = 'a summary') {
  const model = { id: 'model-1', name: 'Model', modality: 'text', status: 'loaded', runtime: 'ollama' };
  return {
    type: 'ollama',
    endpoint: 'http://localhost:11434',
    isConnected: () => true,
    getSupportedModalities: () => ['text'],
    getModels: async () => [model],
    chat: vi.fn(async () => reply),
  };
}

/** Registry stub in the shape `AdapterRegistry` exposes. */
function registry(adapter: unknown) {
  return {
    getAll: () => (adapter ? [adapter] : []),
    findModel: async () => (adapter ? { adapter, model: { id: 'model-1' } } : undefined),
  };
}

/** Builds an app with the given adapter (or none) and default model. */
function appWith(adapter: unknown, defaultModel?: string): Express {
  const instance = express();
  instance.use(express.json({ limit: '5mb' }));
  instance.use(
    '/api/chat',
    createChatRouter({ adapterRegistry: registry(adapter) as never, ...(defaultModel ? { defaultModel } : {}) }),
  );
  instance.use('/api/chat/folders', createFolderRouter());
  return instance;
}

/** Seeds a session and returns it. */
function seedSession(id: string, overrides: Record<string, unknown> = {}) {
  const session = {
    id,
    name: `Session ${id}`,
    modelId: 'model-1',
    systemPrompt: '',
    pinnedMessageIds: [],
    tags: [],
    messageCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
  repos.chatSessionRepository.add(session as never);
  return session;
}

/** Seeds a message and returns it. */
function seedMessage(id: string, overrides: Record<string, unknown> = {}) {
  const message = {
    id,
    sessionId: 'sess-1',
    role: 'user',
    content: 'Hello',
    timestamp: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
  repos.chatMessageRepository.add(message as never);
  return message;
}

beforeAll(async () => {
  // The router writes to repositories; point the DB at a throwaway config dir *before*
  // importing (the db module resolves its path at import time).
  root = mkdtempSync(join(tmpdir(), 'lofi-chat-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createChatRouter, createFolderRouter } = await import('./chat.js'));
  repos = await import('../../services/repositories/index.js');
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

beforeEach(() => {
  repos.chatSessionRepository.replace([]);
  repos.chatMessageRepository.replace([]);
  repos.chatFolderRepository.replace([]);
});

describe('session CRUD', () => {
  it('lists sessions newest-updated first', async () => {
    seedSession('old', { updatedAt: '2026-01-01T00:00:00.000Z' });
    seedSession('new', { updatedAt: '2026-06-01T00:00:00.000Z' });

    const res = await apiRequest(appWith(chatAdapter())).get('/api/chat/sessions').expect(200);

    expect((res.body.data as Array<{ id: string }>).map((s) => s.id)).toEqual(['new', 'old']);
  });

  it('creates a session with sensible defaults', async () => {
    const res = await apiRequest(appWith(chatAdapter())).post('/api/chat/sessions').send({}).expect(201);

    expect(res.body.data).toMatchObject({
      name: 'New Chat',
      modelId: '',
      systemPrompt: '',
      pinnedMessageIds: [],
      tags: [],
      messageCount: 0,
    });
    expect(res.body.data.id).toBeTruthy();
  });

  it('keeps every field the caller supplied, including the optional ones', async () => {
    const res = await apiRequest(appWith(chatAdapter()))
      .post('/api/chat/sessions')
      .send({
        id: 'chosen',
        name: 'Named',
        modelId: 'model-9',
        systemPrompt: 'Be terse.',
        parameters: { temperature: 0.2 },
        memory: { enabled: true },
        folderId: 'folder-1',
        tags: ['work'],
        branchParentId: 'parent-1',
        branchRootId: 'root-1',
      })
      .expect(201);

    expect(res.body.data).toMatchObject({
      id: 'chosen',
      name: 'Named',
      modelId: 'model-9',
      systemPrompt: 'Be terse.',
      parameters: { temperature: 0.2 },
      memory: { enabled: true },
      folderId: 'folder-1',
      tags: ['work'],
      branchParentId: 'parent-1',
      branchRootId: 'root-1',
    });
  });

  it('omits the optional fields entirely when they are not sent', async () => {
    // `defined` keeps the keys out rather than writing `undefined`, which the session
    // shape treats as a different thing from absent.
    const res = await apiRequest(appWith(chatAdapter())).post('/api/chat/sessions').send({}).expect(201);

    for (const key of ['parameters', 'memory', 'folderId', 'branchParentId', 'branchRootId']) {
      expect(res.body.data).not.toHaveProperty(key);
    }
  });

  it('404s a read for a session that is not there', async () => {
    const res = await apiRequest(appWith(chatAdapter())).get('/api/chat/sessions/absent').expect(404);

    expect(res.body.error).toBe('Session not found');
  });

  it('returns one session', async () => {
    seedSession('sess-1');

    const res = await apiRequest(appWith(chatAdapter())).get('/api/chat/sessions/sess-1').expect(200);

    expect(res.body.data).toMatchObject({ id: 'sess-1' });
  });

  it('updates only the fields on the allow-list', async () => {
    // The list is the point: a PUT must not be able to rewrite `messageCount` or the
    // branch links by sending them.
    seedSession('sess-1', { messageCount: 5, branchParentId: 'parent-1' });

    const res = await apiRequest(appWith(chatAdapter()))
      .put('/api/chat/sessions/sess-1')
      .send({ name: 'Renamed', messageCount: 999, branchParentId: 'hijacked', notAField: true })
      .expect(200);

    expect(res.body.data).toMatchObject({ name: 'Renamed', messageCount: 5, branchParentId: 'parent-1' });
    expect(res.body.data).not.toHaveProperty('notAField');
  });

  it('404s an update for a session that is not there', async () => {
    const res = await apiRequest(appWith(chatAdapter()))
      .put('/api/chat/sessions/absent')
      .send({ name: 'x' })
      .expect(404);

    expect(res.body.error).toBe('Session not found');
  });

  it('deletes a session and its messages', async () => {
    seedSession('sess-1');
    seedMessage('m1', { sessionId: 'sess-1' });
    seedMessage('m2', { sessionId: 'sess-2' });

    const res = await apiRequest(appWith(chatAdapter())).delete('/api/chat/sessions/sess-1').expect(200);

    expect(res.body.data).toBe(true);
    // The other session's message survives -- the filter is on sessionId.
    expect(repos.chatMessageRepository.list().map((m) => m.id)).toEqual(['m2']);
  });

  it('404s a delete for a session that is not there', async () => {
    const res = await apiRequest(appWith(chatAdapter())).delete('/api/chat/sessions/absent').expect(404);

    expect(res.body.error).toBe('Session not found');
  });
});

describe('messages', () => {
  it('lists only the messages of the requested session', async () => {
    seedMessage('a', { sessionId: 'sess-1' });
    seedMessage('b', { sessionId: 'sess-2' });

    const res = await apiRequest(appWith(chatAdapter())).get('/api/chat/sessions/sess-1/messages').expect(200);

    expect((res.body.data as Array<{ id: string }>).map((m) => m.id)).toEqual(['a']);
  });

  it('adds a message and bumps the session count', async () => {
    seedSession('sess-1', { messageCount: 2 });

    const res = await apiRequest(appWith(chatAdapter()))
      .post('/api/chat/sessions/sess-1/messages')
      .send({ role: 'assistant', content: 'Hi there', tags: ['focus'] })
      .expect(201);

    expect(res.body.data).toMatchObject({
      sessionId: 'sess-1',
      role: 'assistant',
      content: 'Hi there',
      tags: ['focus'],
    });
    const session = repos.chatSessionRepository.list()[0];
    expect(session?.messageCount).toBe(3);
  });

  it('defaults the role to user and the content to empty', async () => {
    seedSession('sess-1');

    const res = await apiRequest(appWith(chatAdapter()))
      .post('/api/chat/sessions/sess-1/messages')
      .send({})
      .expect(201);

    expect(res.body.data).toMatchObject({ role: 'user', content: '' });
  });

  it('accepts a message for a session that does not exist, without a count to bump', async () => {
    // The route stores the message regardless and only updates the session if it finds
    // one, so an out-of-order write is kept rather than dropped.
    const res = await apiRequest(appWith(chatAdapter()))
      .post('/api/chat/sessions/ghost/messages')
      .send({ content: 'orphan' })
      .expect(201);

    expect(res.body.data).toMatchObject({ sessionId: 'ghost', content: 'orphan' });
    expect(repos.chatMessageRepository.list()).toHaveLength(1);
  });

  it('updates only the message fields on the allow-list', async () => {
    seedSession('sess-1');
    seedMessage('m1', { sessionId: 'sess-1', content: 'Before' });

    const res = await apiRequest(appWith(chatAdapter()))
      .put('/api/chat/sessions/sess-1/messages/m1')
      .send({
        content: 'After',
        edited: true,
        tags: ['focus', 'work'],
        sessionId: 'hijacked',
        timestamp: '1999-01-01T00:00:00.000Z',
      })
      .expect(200);

    expect(res.body.data).toMatchObject({
      content: 'After',
      edited: true,
      tags: ['focus', 'work'],
      sessionId: 'sess-1',
    });
  });

  it('404s an update for a message that is not there', async () => {
    seedSession('sess-1');

    const res = await apiRequest(appWith(chatAdapter()))
      .put('/api/chat/sessions/sess-1/messages/absent')
      .send({ content: 'x' })
      .expect(404);

    expect(res.body.error).toBe('Message not found');
  });

  it('404s an update when the message belongs to another session', async () => {
    // The lookup matches on both ids, so a message cannot be edited through the wrong
    // session's URL.
    seedSession('sess-1');
    seedMessage('m1', { sessionId: 'sess-2' });

    const res = await apiRequest(appWith(chatAdapter()))
      .put('/api/chat/sessions/sess-1/messages/m1')
      .send({ content: 'x' })
      .expect(404);

    expect(res.body.error).toBe('Message not found');
  });

  it('404s when the message vanished between the lookup and the write', async () => {
    // The lookup found the row, but the write reported nothing — the route refuses rather
    // than answering with a record it did not store.
    seedSession('sess-1');
    seedMessage('m1', { sessionId: 'sess-1' });
    const spy = vi.spyOn(repos.chatMessageRepository, 'update').mockReturnValueOnce(undefined);

    const res = await apiRequest(appWith(chatAdapter()))
      .put('/api/chat/sessions/sess-1/messages/m1')
      .send({ content: 'x' })
      .expect(404);

    expect(res.body.error).toBe('Message not found');
    spy.mockRestore();
  });

  it('deletes a message and decrements the session count', async () => {
    seedSession('sess-1', { messageCount: 2 });
    seedMessage('m1', { sessionId: 'sess-1' });

    const res = await apiRequest(appWith(chatAdapter())).delete('/api/chat/sessions/sess-1/messages/m1').expect(200);

    expect(res.body.data).toBe(true);
    expect(repos.chatSessionRepository.list()[0]?.messageCount).toBe(1);
  });

  it('never lets the count go negative', async () => {
    // A count that is already 0 (a session whose messages were removed out of band)
    // must not underflow.
    seedSession('sess-1', { messageCount: 0 });
    seedMessage('m1', { sessionId: 'sess-1' });

    await apiRequest(appWith(chatAdapter())).delete('/api/chat/sessions/sess-1/messages/m1').expect(200);

    expect(repos.chatSessionRepository.list()[0]?.messageCount).toBe(0);
  });

  it('404s a delete for a message that is not there', async () => {
    seedSession('sess-1');

    const res = await apiRequest(appWith(chatAdapter()))
      .delete('/api/chat/sessions/sess-1/messages/absent')
      .expect(404);

    expect(res.body.error).toBe('Message not found');
  });
});

describe('GET /api/chat/search', () => {
  it('returns everything newest-first when no query is given', async () => {
    seedMessage('old', { timestamp: '2026-01-01T00:00:00.000Z' });
    seedMessage('new', { timestamp: '2026-06-01T00:00:00.000Z' });

    const res = await apiRequest(appWith(chatAdapter())).get('/api/chat/search').expect(200);

    expect((res.body.data as Array<{ id: string }>).map((m) => m.id)).toEqual(['new', 'old']);
  });

  it('matches the query case-insensitively and trims it', async () => {
    seedMessage('a', { content: 'The Quick brown fox' });
    seedMessage('b', { content: 'unrelated' });

    const res = await apiRequest(appWith(chatAdapter())).get('/api/chat/search?q=%20QUICK%20').expect(200);

    expect((res.body.data as Array<{ id: string }>).map((m) => m.id)).toEqual(['a']);
  });

  it('scopes the search to one session', async () => {
    seedMessage('a', { sessionId: 'sess-1', content: 'match' });
    seedMessage('b', { sessionId: 'sess-2', content: 'match' });

    const res = await apiRequest(appWith(chatAdapter())).get('/api/chat/search?q=match&sessionId=sess-1').expect(200);

    expect((res.body.data as Array<{ id: string }>).map((m) => m.id)).toEqual(['a']);
  });

  it('caps the result count at the requested limit', async () => {
    for (let index = 0; index < 5; index += 1) {
      seedMessage(`m${index}`, { timestamp: `2026-01-0${index + 1}T00:00:00.000Z` });
    }

    const res = await apiRequest(appWith(chatAdapter())).get('/api/chat/search?limit=2').expect(200);

    expect(res.body.data).toHaveLength(2);
  });

  it('accepts a limit far larger than the store without erroring', async () => {
    // The clamp at 200 only shows against a bigger store, so what this pins is that an
    // absurd limit is clamped rather than rejected.
    seedMessage('only');

    const res = await apiRequest(appWith(chatAdapter())).get('/api/chat/search?limit=1000000').expect(200);

    expect(res.body.data).toHaveLength(1);
  });
});

describe('POST /api/chat/sessions/:id/summarize', () => {
  it('404s a session that is not there', async () => {
    const res = await apiRequest(appWith(chatAdapter()))
      .post('/api/chat/sessions/absent/summarize')
      .send({})
      .expect(404);

    expect(res.body.error).toBe('Session not found');
  });

  it('answers an empty conversation without reaching a model', async () => {
    seedSession('sess-1');
    const adapter = chatAdapter();

    const res = await apiRequest(appWith(adapter)).post('/api/chat/sessions/sess-1/summarize').send({}).expect(200);

    expect(res.body.data).toEqual({ summary: 'Empty conversation.' });
    expect(adapter.chat).not.toHaveBeenCalled();
  });

  it('400s when the session names no model and there is no default', async () => {
    seedSession('sess-1', { modelId: '' });
    seedMessage('m1', { sessionId: 'sess-1' });

    const res = await apiRequest(appWith(chatAdapter()))
      .post('/api/chat/sessions/sess-1/summarize')
      .send({})
      .expect(400);

    expect(res.body.error).toContain('no default text model is configured');
  });

  it('400s when the named model cannot be resolved', async () => {
    seedSession('sess-1', { modelId: 'gone' });
    seedMessage('m1', { sessionId: 'sess-1' });

    const res = await apiRequest(appWith(undefined)).post('/api/chat/sessions/sess-1/summarize').send({}).expect(400);

    expect(res.body.error).toBe("No connected text model 'gone' to summarize with.");
  });

  it('falls back to the configured default model', async () => {
    // A session with no model of its own uses the server default rather than failing --
    // this is what replaced the old hardcoded `gemma2:2b`.
    seedSession('sess-1', { modelId: '' });
    seedMessage('m1', { sessionId: 'sess-1', content: 'hi' });
    const adapter = chatAdapter('the summary');

    const res = await apiRequest(appWith(adapter, 'default-model'))
      .post('/api/chat/sessions/sess-1/summarize')
      .send({})
      .expect(200);

    expect(res.body.data).toEqual({ summary: 'the summary' });
    expect(adapter.chat).toHaveBeenCalled();
  });

  it('summarizes, trims the reply, stores it and labels the speakers', async () => {
    seedSession('sess-1');
    seedMessage('m1', { sessionId: 'sess-1', role: 'user', content: 'What next?' });
    seedMessage('m2', { sessionId: 'sess-1', role: 'assistant', agentName: 'Pixel', content: 'Wireframes.' });
    const adapter = chatAdapter('  padded summary  ');

    const res = await apiRequest(appWith(adapter)).post('/api/chat/sessions/sess-1/summarize').send({}).expect(200);

    expect(res.body.data).toEqual({ summary: 'padded summary' });
    expect(repos.chatSessionRepository.list()[0]?.summary).toBe('padded summary');
    const [, messages] = adapter.chat.mock.calls[0] as [string, Array<{ content: string }>];
    expect(messages[1]?.content).toBe('User: What next?\nPixel: Wireframes.');
  });

  it('falls back to a message when the model returned nothing usable', async () => {
    seedSession('sess-1');
    seedMessage('m1', { sessionId: 'sess-1' });
    const adapter = chatAdapter('   ');

    const res = await apiRequest(appWith(adapter)).post('/api/chat/sessions/sess-1/summarize').send({}).expect(200);

    expect(res.body.data).toEqual({ summary: 'Could not generate summary.' });
  });

  it('500s when the model call fails', async () => {
    seedSession('sess-1');
    seedMessage('m1', { sessionId: 'sess-1' });
    const adapter = chatAdapter();
    adapter.chat.mockRejectedValue(new Error('runtime offline'));

    const res = await apiRequest(appWith(adapter)).post('/api/chat/sessions/sess-1/summarize').send({}).expect(500);

    expect(res.body.error).toBe('Failed to generate summary');
  });

  it('records the tokens the runtime reported for the summary', async () => {
    // The summarize call is measured like any other generation, and the token counts come
    // from the adapter's own listener rather than from a second read of the reply.
    seedSession('sess-1');
    seedMessage('m1', { sessionId: 'sess-1' });
    const adapter = chatAdapter('the summary');
    adapter.chat.mockImplementation(async (...args: unknown[]) => {
      const onUsage = args[4] as ((usage: { prompt: number; completion: number; total: number }) => void) | undefined;
      onUsage?.({ prompt: 9, completion: 4, total: 13 });
      return 'the summary';
    });

    await apiRequest(appWith(adapter)).post('/api/chat/sessions/sess-1/summarize').send({}).expect(200);

    expect(repos.usageEventRepository.list().at(-1)?.tokens).toEqual({ prompt: 9, completion: 4, total: 13 });
  });
});

describe('requests with no body at all', () => {
  // Every write route reads `req.body || {}`, so a client that sends nothing must get the
  // documented defaults rather than a crash on `undefined.id`. supertest omits both the body
  // and the Content-Type, which is what leaves `req.body` undefined.
  it('creates a session with the defaults', async () => {
    const res = await apiRequest(appWith(chatAdapter())).post('/api/chat/sessions').expect(201);

    expect(res.body.data).toMatchObject({ name: 'New Chat', modelId: '', systemPrompt: '' });
  });

  it('updates a session to the same values it already had', async () => {
    seedSession('sess-1');

    const res = await apiRequest(appWith(chatAdapter())).put('/api/chat/sessions/sess-1').expect(200);

    expect(res.body.data).toMatchObject({ id: 'sess-1', name: 'Session sess-1' });
  });

  it('adds a message with the defaults', async () => {
    seedSession('sess-1');

    const res = await apiRequest(appWith(chatAdapter())).post('/api/chat/sessions/sess-1/messages').expect(201);

    expect(res.body.data).toMatchObject({ role: 'user', content: '', sessionId: 'sess-1' });
  });

  it('keeps a caller-supplied message timestamp', async () => {
    seedSession('sess-1');

    const res = await apiRequest(appWith(chatAdapter()))
      .post('/api/chat/sessions/sess-1/messages')
      .send({ content: 'backdated', timestamp: '2025-01-02T03:04:05.000Z' })
      .expect(201);

    // A supplied timestamp is honoured rather than replaced by "now", which is what lets a
    // transcript be imported without rewriting every message's time.
    expect(new Date(res.body.data.timestamp).toISOString()).toBe('2025-01-02T03:04:05.000Z');
  });

  it('updates a message to the same values it already had', async () => {
    seedSession('sess-1');
    seedMessage('m1', { sessionId: 'sess-1' });

    const res = await apiRequest(appWith(chatAdapter())).put('/api/chat/sessions/sess-1/messages/m1').expect(200);

    expect(res.body.data).toMatchObject({ id: 'm1', content: 'Hello' });
  });

  it('creates a folder with the defaults', async () => {
    const res = await apiRequest(appWith(chatAdapter())).post('/api/chat/folders').expect(201);

    expect(res.body.data).toMatchObject({ name: 'Untitled Folder', sessionIds: [] });
  });

  it('updates a folder to the same values it already had', async () => {
    const created = await apiRequest(appWith(chatAdapter()))
      .post('/api/chat/folders')
      .send({ name: 'Folder' })
      .expect(201);

    const res = await apiRequest(appWith(chatAdapter())).put(`/api/chat/folders/${created.body.data.id}`).expect(200);

    expect(res.body.data).toMatchObject({ name: 'Folder' });
  });
});

describe('message deletion and summary labels', () => {
  it('deletes a message whose session is already gone', async () => {
    // A message can outlive its session (an out-of-order write is kept rather than dropped),
    // so the count update is guarded rather than assumed.
    seedMessage('orphan', { sessionId: 'gone' });

    await apiRequest(appWith(chatAdapter())).delete('/api/chat/sessions/gone/messages/orphan').expect(200);

    expect(repos.chatMessageRepository.list()).toHaveLength(0);
  });

  it('labels an assistant message with no agent name as "Assistant"', async () => {
    seedSession('sess-1');
    seedMessage('m1', { sessionId: 'sess-1', role: 'assistant', content: 'Plain reply' });
    const adapter = chatAdapter('the summary');

    await apiRequest(appWith(adapter)).post('/api/chat/sessions/sess-1/summarize').send({}).expect(200);

    const [, messages] = adapter.chat.mock.calls[0] as [string, Array<{ content: string }>];
    expect(messages[1]?.content).toBe('Assistant: Plain reply');
  });
});

describe('the folder router', () => {
  it('creates a folder with defaults and lists it', async () => {
    const app = appWith(chatAdapter());

    const created = await apiRequest(app).post('/api/chat/folders').send({}).expect(201);
    expect(created.body.data).toMatchObject({ name: 'Untitled Folder', sessionIds: [] });

    const list = await apiRequest(app).get('/api/chat/folders').expect(200);
    expect(list.body.data).toHaveLength(1);
  });

  it('keeps a supplied id, name, colour and sessions', async () => {
    const res = await apiRequest(appWith(chatAdapter()))
      .post('/api/chat/folders')
      .send({ id: 'folder-1', name: 'Work', color: '#fff', sessionIds: ['sess-1'] })
      .expect(201);

    expect(res.body.data).toMatchObject({ id: 'folder-1', name: 'Work', color: '#fff', sessionIds: ['sess-1'] });
  });

  it('404s an update for a folder that is not there', async () => {
    const res = await apiRequest(appWith(chatAdapter()))
      .put('/api/chat/folders/absent')
      .send({ name: 'x' })
      .expect(404);

    expect(res.body.error).toBe('Folder not found');
  });

  it('updates a folder', async () => {
    const app = appWith(chatAdapter());
    await apiRequest(app).post('/api/chat/folders').send({ id: 'folder-1', name: 'Before' }).expect(201);

    const res = await apiRequest(app).put('/api/chat/folders/folder-1').send({ name: 'After' }).expect(200);

    expect(res.body.data).toMatchObject({ id: 'folder-1', name: 'After' });
  });

  it('404s a delete for a folder that is not there', async () => {
    const res = await apiRequest(appWith(chatAdapter())).delete('/api/chat/folders/absent').expect(404);

    expect(res.body.error).toBe('Folder not found');
  });

  it('deletes a folder', async () => {
    const app = appWith(chatAdapter());
    await apiRequest(app).post('/api/chat/folders').send({ id: 'folder-1' }).expect(201);

    const res = await apiRequest(app).delete('/api/chat/folders/folder-1').expect(200);

    expect(res.body.data).toBe(true);
    const list = await apiRequest(app).get('/api/chat/folders').expect(200);
    expect(list.body.data).toEqual([]);
  });
});
