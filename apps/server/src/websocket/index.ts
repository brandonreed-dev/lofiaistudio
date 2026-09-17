import { WebSocketServer, WebSocket } from 'ws';
import { createServer } from 'http';
import type { IncomingMessage } from 'http';
import type { AdapterRegistry } from '../adapters/index.js';
import type { RuntimeAdapter } from '../adapters/base.js';
import type { CloudAdapterRegistry } from '../adapters/cloud/index.js';
import { OllamaAdapter } from '../adapters/ollama.js';
import { handleChatMessage, type ChatCapableAdapter } from './chatHandler.js';
import { handleGroupChatMessage } from './groupChatHandler.js';
import type { CloudProvider, GroupChatServerRequest, RuntimeType } from '@lofiaistudio/shared';
import { CLOUD_PROVIDERS, RUNTIME_LABELS } from '@lofiaistudio/shared';
import { modelDownloadManager } from '../services/modelDownloadManager.js';
import { isAuthEnabled } from '../services/auth/index.js';
import { getSessionByToken } from '../services/auth/index.js';

/** True when `id` names a cloud provider (as opposed to a local runtime). */
function isCloudProviderId(id: string): id is CloudProvider {
  return Object.prototype.hasOwnProperty.call(CLOUD_PROVIDERS, id);
}

/**
 * Narrow a generic adapter to the streaming-chat contract. Adapters that
 * cannot chat (image/audio/video/3D only) return `undefined`.
 */
function asChatCapable(adapter: RuntimeAdapter): ChatCapableAdapter | undefined {
  return typeof (adapter as { chat?: unknown }).chat === 'function'
    ? (adapter as unknown as ChatCapableAdapter)
    : undefined;
}

interface ChatTargetRequest {
  modelId: string;
  /** Provider chosen in the UI (local runtime or cloud provider). */
  provider?: string;
  /** Legacy alias for `provider`; older clients only send this. */
  runtime?: string;
}

interface ChatTarget {
  adapter: ChatCapableAdapter;
  /** Human-readable provider name, used in error/activity messages. */
  label: string;
  /** Agent tool-calling loops only run against the Ollama adapter. */
  allowTools: boolean;
}

/**
 * Resolve which adapter should serve a chat request.
 *
 * Resolution order:
 *  1. An explicit `provider` that is a **cloud provider** → its cloud adapter
 *     (streaming works through the same `chat()` contract).
 *  2. An explicit `provider` that is a **local runtime** → that runtime's
 *     adapter, connected on demand. This removes the ambiguity of the same
 *     model id existing on two runtimes (llama.cpp used to always win).
 *  3. No provider (legacy clients, agents) → the registry's local-first order,
 *     i.e. exactly the previous behavior.
 *
 * Returns `{ error }` instead of throwing so the caller can send a typed
 * WebSocket error frame.
 */
async function resolveChatTarget(
  adapterRegistry: AdapterRegistry,
  cloudAdapterRegistry: CloudAdapterRegistry | undefined,
  request: ChatTargetRequest
): Promise<ChatTarget | { error: string }> {
  const { modelId } = request;
  const requested = request.provider || request.runtime;

  if (requested) {
    // ── Cloud provider explicitly selected ──────────────────────────────
    const cloud = cloudAdapterRegistry?.get(requested as CloudProvider);
    if (cloud) {
      if (!cloud.supportedModalities.includes('text')) {
        return { error: `Provider "${requested}" does not support text generation.` };
      }
      return { adapter: cloud, label: cloud.name, allowTools: false };
    }
    if (isCloudProviderId(requested)) {
      return {
        error: `Cloud provider "${requested}" is not configured — add an API key in the Integrations panel.`,
      };
    }

    // ── Local runtime explicitly selected ───────────────────────────────
    const match = await adapterRegistry.findModel(modelId, requested as RuntimeType);
    if (!match || match.model.modality !== 'text') {
      return { error: `No text model "${modelId}" on provider "${requested}".` };
    }
    const chatCapable = asChatCapable(match.adapter);
    if (!chatCapable) {
      return { error: `Provider "${requested}" cannot serve text chat.` };
    }
    const connected = await adapterRegistry.ensureConnected(match.adapter);
    if (!connected) {
      return { error: `Provider "${requested}" is not reachable. Start it or choose another provider.` };
    }
    return {
      adapter: chatCapable,
      label: RUNTIME_LABELS[match.adapter.type] ?? match.adapter.type,
      // Tool calling is implemented against the Ollama adapter only.
      allowTools: match.adapter.type === 'ollama',
    };
  }

  // ── Legacy path: no provider supplied ────────────────────────────────
  const match = await adapterRegistry.findModel(modelId);
  const missingModelError = `No connected text model found for "${modelId}". Download a model in Models → Catalog, or connect Ollama and pull it.`;
  if (!match || match.model.modality !== 'text') {
    return { error: missingModelError };
  }
  const chatCapable = asChatCapable(match.adapter);
  if (!chatCapable) {
    return { error: missingModelError };
  }
  const connected = await adapterRegistry.ensureConnected(match.adapter);
  if (!connected) {
    return { error: missingModelError };
  }
  return {
    adapter: chatCapable,
    label: RUNTIME_LABELS[match.adapter.type] ?? match.adapter.type,
    allowTools: true,
  };
}

/** Extract the `?token=` query param from the WebSocket upgrade request. */
function tokenFromRequest(req: IncomingMessage): string | undefined {
  const url = req.url ?? '';
  const queryIndex = url.indexOf('?');
  if (queryIndex === -1) return undefined;
  const params = new URLSearchParams(url.slice(queryIndex + 1));
  return params.get('token') ?? undefined;
}

export function createWebSocketServer(
  server: ReturnType<typeof createServer>,
  adapterRegistry: AdapterRegistry,
  port: string | number,
  cloudAdapterRegistry?: CloudAdapterRegistry
) {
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
          const target = await resolveChatTarget(adapterRegistry, cloudAdapterRegistry, payload);

          if ('error' in target) {
            ws.send(JSON.stringify({
              type: 'error',
              requestId: payload.requestId,
              error: target.error,
            }));
            return;
          }

          // Tool-calling agent loops are Ollama-only; other providers (and
          // cloud APIs) go straight to plain streaming chat.
          const ollamaAdapter = target.allowTools
            ? (adapterRegistry.get('ollama') as OllamaAdapter | undefined)
            : undefined;
          await handleChatMessage(ws, payload, target.adapter, port, ollamaAdapter);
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