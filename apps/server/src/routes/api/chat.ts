import { Router } from 'express';
import type { ChatSession, ChatMessage, ChatFolder } from '@lofiaistudio/shared';
import { defined, newId } from '@lofiaistudio/shared';
import {
  chatFolderRepository,
  chatMessageRepository,
  chatSessionRepository,
} from '../../services/repositories/index.js';
import { createLogger } from '../../services/logger.js';
import { createApiRouteHelpers } from './context.js';
import { measureUsage } from '../../services/usage/usageRecorder.js';
import type { AdapterRegistry } from '../../adapters/index.js';
import { asChatCapable } from '../../adapters/base.js';

const log = createLogger('chat');

/** Instruction used by the summarize endpoint. */
const SUMMARY_PROMPT =
  'Summarize the following conversation in 2-3 sentences. Focus on key decisions, topics discussed, and outcomes.';

export interface ChatRouterDeps {
  adapterRegistry: AdapterRegistry;
  /** Model used when the session does not name one (`DEFAULT_TEXT_MODEL`). */
  defaultModel?: string;
}

/**
 * Chat session & message CRUD + search + summarization API.
 *
 * Endpoints:
 *   GET    /api/chat/sessions                   — list all sessions
 *   POST   /api/chat/sessions                   — create a session
 *   GET    /api/chat/sessions/:id               — get session metadata
 *   PUT    /api/chat/sessions/:id               — update session (rename, pin, folder, summary)
 *   DELETE /api/chat/sessions/:id               — delete session + messages
 *   GET    /api/chat/sessions/:id/messages      — get messages for a session
 *   POST   /api/chat/sessions/:id/messages      — add a message
 *   PUT    /api/chat/sessions/:id/messages/:mid — update a message (edit/reactions)
 *   DELETE /api/chat/sessions/:id/messages/:mid — delete a message
 *   GET    /api/chat/search?q=&sessionId=&limit= — search messages
 *   POST   /api/chat/sessions/:id/summarize     — generate summary via LLM
 */
export function createChatRouter(deps: ChatRouterDeps): Router {
  const router = Router();
  const { respond, fail } = createApiRouteHelpers(router);
  const { adapterRegistry, defaultModel } = deps;

  // ── Sessions ──────────────────────────────────────────────────────

  /** List all sessions (sorted by updatedAt desc) */
  router.get('/sessions', (_req, res) => {
    const sessions = chatSessionRepository
      .list()
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    respond(res, sessions);
  });

  /** Create a new session */
  router.post('/sessions', (req, res) => {
    const now = new Date().toISOString();
    const body = req.body || {};
    const session: ChatSession = {
      id: body.id ?? newId(),
      name: body.name ?? 'New Chat',
      modelId: body.modelId ?? '',
      systemPrompt: body.systemPrompt ?? '',
      ...defined('parameters', body.parameters ?? undefined),
      ...defined('memory', body.memory ?? undefined),
      ...defined('folderId', body.folderId ?? undefined),
      pinnedMessageIds: [],
      tags: body.tags ?? [],
      ...defined('branchParentId', body.branchParentId ?? undefined),
      ...defined('branchRootId', body.branchRootId ?? undefined),
      // Stamped by the client from the Studio-wide scope; read-time resolution treats an absent value
      // as `Internal`, which is why an older client still produces a correctly scoped session.
      ...defined('projectId', body.projectId ?? undefined),
      messageCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    chatSessionRepository.add(session);
    respond(res, session, 201);
  });

  /** Get a single session */
  router.get('/sessions/:id', (req, res) => {
    const sessions = chatSessionRepository.list();
    const session = sessions.find((s) => s.id === req.params.id);
    if (!session) {
      fail(res, 'Session not found', 404);
      return;
    }
    respond(res, session);
  });

  /** Update session metadata */
  router.put('/sessions/:id', (req, res) => {
    const now = new Date().toISOString();
    const updates = req.body || {};
    const allowedFields = [
      'name',
      'modelId',
      'systemPrompt',
      'parameters',
      'memory',
      'folderId',
      'pinnedMessageIds',
      'tags',
      'summary',
      // Re-scoping a conversation is a deliberate edit from the drawer; without this an update that
      // carried `projectId` would be silently dropped.
      'projectId',
    ];

    const filtered: Record<string, unknown> = { updatedAt: now };
    for (const field of allowedFields) {
      if (field in updates) {
        filtered[field] = updates[field];
      }
    }

    const updated = chatSessionRepository.update(req.params.id, filtered as Partial<ChatSession>);
    if (!updated) {
      fail(res, 'Session not found', 404);
      return;
    }
    respond(res, updated);
  });

  /** Delete a session and its messages */
  router.delete('/sessions/:id', (req, res) => {
    const sessionId = req.params.id;
    const deleted = chatSessionRepository.remove(sessionId);
    if (!deleted) {
      fail(res, 'Session not found', 404);
      return;
    }
    // Also delete all messages for this session
    const allMessages = chatMessageRepository.list();
    const remaining = allMessages.filter((m) => m.sessionId !== sessionId);
    chatMessageRepository.replace(remaining);

    respond(res, true);
  });

  // ── Messages ──────────────────────────────────────────────────────

  /** Get messages for a session */
  router.get('/sessions/:id/messages', (req, res) => {
    const sessionId = req.params.id;
    const allMessages = chatMessageRepository.list();
    const messages = allMessages.filter((m) => m.sessionId === sessionId);
    respond(res, messages);
  });

  /** Add a message to a session */
  router.post('/sessions/:id/messages', (req, res) => {
    const sessionId = req.params.id;
    const body = req.body || {};

    const message: ChatMessage & { sessionId: string } = {
      id: body.id ?? newId(),
      sessionId,
      role: body.role ?? 'user',
      content: body.content ?? '',
      timestamp: body.timestamp ? new Date(body.timestamp) : new Date(),
      reactions: body.reactions ?? undefined,
      tags: body.tags ?? undefined,
      references: body.references ?? undefined,
      toolCalls: body.toolCalls ?? undefined,
      replyToId: body.replyToId ?? undefined,
      edited: body.edited ?? undefined,
      agentId: body.agentId ?? undefined,
      agentName: body.agentName ?? undefined,
      agentColor: body.agentColor ?? undefined,
      agentAvatarUrl: body.agentAvatarUrl ?? undefined,
    };

    chatMessageRepository.add(message);

    // Update session message count & updatedAt
    const sessions = chatSessionRepository.list();
    const sessionIdx = sessions.findIndex((s) => s.id === sessionId);
    if (sessionIdx >= 0) {
      const now = new Date().toISOString();
      chatSessionRepository.update(sessionId, {
        messageCount: (sessions[sessionIdx]?.messageCount || 0) + 1,
        updatedAt: now,
      } as Partial<ChatSession>);
    }

    respond(res, message, 201);
  });

  /** Update a message (content edit, reactions, tool calls) */
  router.put('/sessions/:id/messages/:messageId', (req, res) => {
    const { id: sessionId, messageId } = req.params;
    const allMessages = chatMessageRepository.list();
    const existing = allMessages.find((m) => m.id === messageId && m.sessionId === sessionId);
    if (!existing) {
      fail(res, 'Message not found', 404);
      return;
    }

    const body = req.body || {};
    const allowedFields = ['content', 'edited', 'reactions', 'tags', 'toolCalls', 'replyToId'] as const;
    const updates: Partial<ChatMessage & { sessionId: string }> = {};
    for (const field of allowedFields) {
      if (field in body) {
        (updates as Record<string, unknown>)[field] = body[field];
      }
    }

    const updated = chatMessageRepository.update(messageId, updates);
    if (!updated) {
      fail(res, 'Message not found', 404);
      return;
    }

    // Touch the parent session so its ordering stays fresh.
    const now = new Date().toISOString();
    chatSessionRepository.update(sessionId, { updatedAt: now } as Partial<ChatSession>);

    respond(res, updated);
  });

  /** Delete a single message */
  router.delete('/sessions/:id/messages/:messageId', (req, res) => {
    const { id: sessionId, messageId } = req.params;
    const allMessages = chatMessageRepository.list();
    const existing = allMessages.find((m) => m.id === messageId && m.sessionId === sessionId);
    if (!existing) {
      fail(res, 'Message not found', 404);
      return;
    }

    chatMessageRepository.remove(messageId);

    const sessions = chatSessionRepository.list();
    const sessionIdx = sessions.findIndex((s) => s.id === sessionId);
    if (sessionIdx >= 0) {
      const now = new Date().toISOString();
      chatSessionRepository.update(sessionId, {
        messageCount: Math.max(0, (sessions[sessionIdx]?.messageCount || 0) - 1),
        updatedAt: now,
      } as Partial<ChatSession>);
    }

    respond(res, true);
  });

  // ── Search ─────────────────────────────────────────────────────────

  /** Search messages across all sessions or within a specific session */
  router.get('/search', (req, res) => {
    const q = ((req.query.q as string) || '').toLowerCase().trim();
    const sessionId = req.query.sessionId as string | undefined;
    const limit = Math.min(parseInt(req.query.limit as string) || 50, 200);

    let messages = chatMessageRepository.list();

    if (sessionId) {
      messages = messages.filter((m) => m.sessionId === sessionId);
    }

    if (q) {
      messages = messages.filter((m) => m.content.toLowerCase().includes(q));
    }

    // Sort by timestamp desc
    messages.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    messages = messages.slice(0, limit);

    respond(res, messages);
  });

  // ── Summarization ─────────────────────────────────────────────────

  /**
   * Summarize a session.
   *
   * Resolved through the adapter registry rather than posting to Ollama directly:
   * the session may sit on any local runtime or a cloud provider, and the old
   * hardcoded \`gemma2:2b\` fallback quietly ignored the model the user picked.
   */
  router.post('/sessions/:id/summarize', async (req, res) => {
    const session = chatSessionRepository.list().find((entry) => entry.id === req.params.id);
    if (!session) return fail(res, 'Session not found', 404);

    const messages = chatMessageRepository.list().filter((m) => m.sessionId === session.id);
    if (messages.length === 0) return respond(res, { summary: 'Empty conversation.' });

    const modelId = session.modelId || defaultModel;
    if (!modelId) {
      return fail(res, 'No model selected for this chat, and no default text model is configured.', 400);
    }

    const match = await adapterRegistry.findModel(modelId);
    const adapter = match ? asChatCapable(match.adapter) : undefined;
    if (!match || !adapter) {
      return fail(res, `No connected text model '${modelId}' to summarize with.`, 400);
    }

    // The last 40 messages: enough context for a summary without an unbounded prompt.
    const conversation = messages
      .slice(-40)
      .map((m) => `${m.role === 'user' ? 'User' : m.agentName || 'Assistant'}: ${m.content}`)
      .join('\n');

    try {
      let reported: { prompt?: number; completion?: number; total?: number } | undefined;
      const summary = (
        await measureUsage(
          {
            modality: 'text',
            operation: 'summarize',
            source: 'api',
            modelId: match.model.id,
            runtime: match.model.runtime,
            tokens: () => reported,
          },
          () =>
            adapter.chat(
              match.model.id,
              [
                { id: 'summary-system', role: 'system', content: SUMMARY_PROMPT, timestamp: new Date() },
                { id: 'summary-user', role: 'user', content: conversation, timestamp: new Date() },
              ],
              { temperature: 0.3, maxTokens: 256 },
              undefined,
              (usage) => {
                reported = usage;
              },
            ),
        )
      ).trim();

      const text = summary || 'Could not generate summary.';
      chatSessionRepository.update(session.id, { summary: text, updatedAt: new Date().toISOString() });
      return respond(res, { summary: text });
    } catch (error) {
      log.error({ err: error }, 'Failed to summarize session');
      return fail(res, 'Failed to generate summary');
    }
  });

  return router;
}

/**
 * Folder CRUD for chat sessions.
 */
export function createFolderRouter(): Router {
  const router = Router();
  const { respond, fail } = createApiRouteHelpers(router);

  router.get('/', (_req, res) => {
    const folders = chatFolderRepository.list();
    respond(res, folders);
  });

  router.post('/', (req, res) => {
    const now = new Date().toISOString();
    const body = req.body || {};
    const folder: ChatFolder = {
      id: body.id ?? newId(),
      name: body.name ?? 'Untitled Folder',
      color: body.color ?? undefined,
      sessionIds: body.sessionIds ?? [],
      createdAt: now,
      updatedAt: now,
    };
    chatFolderRepository.add(folder);
    respond(res, folder, 201);
  });

  router.put('/:id', (req, res) => {
    const updates = req.body || {};
    const updated = chatFolderRepository.update(req.params.id, {
      ...updates,
      updatedAt: new Date().toISOString(),
    } as Partial<ChatFolder>);
    if (!updated) return fail(res, 'Folder not found', 404);
    respond(res, updated);
  });

  router.delete('/:id', (req, res) => {
    const deleted = chatFolderRepository.remove(req.params.id);
    if (!deleted) return fail(res, 'Folder not found', 404);
    respond(res, true);
  });

  return router;
}
