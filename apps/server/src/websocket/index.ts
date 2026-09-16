import { WebSocketServer, WebSocket } from 'ws';
import { createServer } from 'http';
import type { IncomingMessage } from 'http';
import type { AdapterRegistry } from '../adapters/index.js';
import type { TextAdapter } from '../adapters/base.js';
import { OllamaAdapter } from '../adapters/ollama.js';
import { handleChatMessage } from './chatHandler.js';
import { handleGroupChatMessage } from './groupChatHandler.js';
import type { GroupChatServerRequest } from '@lofiaistudio/shared';
import { modelDownloadManager } from '../services/modelDownloadManager.js';
import { isAuthEnabled } from '../services/auth/index.js';
import { getSessionByToken } from '../services/auth/index.js';

/**
 * Resolve the text adapter that should serve a chat request for `modelId`.
 * Resolution order follows the adapter registry (built-in llama.cpp first,
 * then Ollama, ...) — this is what makes the engine "local-first".
 *
 * If the owning adapter isn't connected yet (e.g. connectAll() hasn't finished
 * at startup, or the adapter was never triggered), we attempt to connect it
 * rather than failing — otherwise models listed by GET /api/models/:modality
 * (which calls getModels() directly with no connection gate) would be visible
 * but unusable for chat.
 */
async function resolveTextAdapter(adapterRegistry: AdapterRegistry, modelId: string): Promise<TextAdapter | undefined> {
  const match = await adapterRegistry.findModel(modelId);
  if (!match || match.model.modality !== 'text') return undefined;
  const connected = await adapterRegistry.ensureConnected(match.adapter);
  if (!connected) return undefined;
  return match.adapter as TextAdapter;
}

/** Extract the `?token=` query param from the WebSocket upgrade request. */
function tokenFromRequest(req: IncomingMessage): string | undefined {
  const url = req.url ?? '';
  const queryIndex = url.indexOf('?');
  if (queryIndex === -1) return undefined;
  const params = new URLSearchParams(url.slice(queryIndex + 1));
  return params.get('token') ?? undefined;
}

export function createWebSocketServer(server: ReturnType<typeof createServer>, adapterRegistry: AdapterRegistry, port: string | number) {
  const wss = new WebSocketServer({ server, path: '/ws' });

  // Broadcast model download lifecycle events (progress / complete / error)
  // to every connected client. The download manager throttles progress to
  // avoid flooding clients.
  modelDownloadManager.on('event', (event: unknown) => {
    const payload = JSON.stringify(event);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  });

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    // Accounts & auth (v0.2.0): when the app is in auth-enforced mode, every
    // WebSocket client must present a valid session token via `?token=`.
    if (isAuthEnabled()) {
      const session = tokenFromRequest(req) ? getSessionByToken(tokenFromRequest(req)) : undefined;
      if (!session) {
        ws.close(1008, 'Unauthorized: missing or invalid session token');
        return;
      }
    }

    console.log('WebSocket client connected');

    // Bring new clients up to speed with the current download state.
    for (const job of modelDownloadManager.listDownloads()) {
      ws.send(JSON.stringify({ type: 'download_progress', payload: job }));
    }

    ws.on('message', async (data: Buffer) => {
      try {
        const message = JSON.parse(data.toString());

        if (message.type === 'chat') {
          const payload = message.payload;
          const adapter = await resolveTextAdapter(adapterRegistry, payload.modelId);

          if (!adapter) {
            ws.send(JSON.stringify({
              type: 'error',
              requestId: payload.requestId,
              error: `No connected text model found for "${payload.modelId}". Download a model in Models → Catalog, or connect Ollama and pull it.`,
            }));
            return;
          }

          const ollamaAdapter = adapterRegistry.get('ollama') as OllamaAdapter | undefined;
          await handleChatMessage(ws, payload, adapter, port, ollamaAdapter);
        } else if (message.type === 'group_chat') {
          const payload = message.payload as GroupChatServerRequest['payload'];

          const adapter = adapterRegistry.get('ollama');
          if (!adapter || !adapter.isConnected()) {
            ws.send(JSON.stringify({
              type: 'error',
              requestId: payload.roomId,
              error: 'Ollama adapter not connected',
            }));
            return;
          }

          await handleGroupChatMessage(ws, payload, adapter as OllamaAdapter);
        }
      } catch (error) {
        console.error('WebSocket message error:', error);
      }
    });

    ws.on('close', () => {
      console.log('WebSocket client disconnected');
    });
  });

  return wss;
}