import { WebSocketServer, WebSocket } from 'ws';
import { createServer } from 'http';
import type { IncomingMessage } from 'http';
import type { AdapterRegistry } from '../adapters/index.js';
import { asChatCapable, asToolCapable, type ChatCapableAdapter, type ToolCapableAdapter } from '../adapters/base.js';
import type { CloudAdapterRegistry } from '../adapters/cloud/index.js';
import { handleChatMessage } from './chatHandler.js';
import { handleGroupChatMessage } from './groupChatHandler.js';
import type { CloudProvider, GroupChatServerRequest, RuntimeType } from '@lofiaistudio/shared';
import { CLOUD_PROVIDERS, RUNTIME_LABELS, defined } from '@lofiaistudio/shared';
import type { RuntimeModelStatusEvent } from '../adapters/base.js';
import { modelDownloadManager } from '../services/modelDownloadManager.js';
import { isAuthEnabled } from '../services/auth/index.js';
import { resolveBearerCredential } from '../services/auth/credentials.js';
import { scopeAllows } from '../services/auth/apiTokens.js';
import {
  isHostAllowed,
  isOriginAllowed,
  tokenMatches,
  TRANSPORT_TOKEN_HEADER,
  TRANSPORT_TOKEN_QUERY,
} from '../services/transportSecurity.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('websocket');

/** True when `id` names a cloud provider (as opposed to a local runtime). */
function isCloudProviderId(id: string): id is CloudProvider {
  return Object.prototype.hasOwnProperty.call(CLOUD_PROVIDERS, id);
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
  /** Provider/runtime id, recorded on the usage event. */
  provider: string;
  /**
   * The adapter's tool round, when it has one.
   *
   * A capability probe (`asToolCapable`), not a class check: a runtime that can answer a tool round
   * gets one, and `allowTools` is exactly this value's presence. It used to be
   * `adapter.type === 'ollama'`, which meant every studio action died on the other four runtimes.
   */
  toolAdapter?: ToolCapableAdapter;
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
  request: ChatTargetRequest,
): Promise<ChatTarget | { error: string }> {
  const { modelId } = request;
  const requested = request.provider || request.runtime;

  if (requested) {
    // ── Cloud provider explicitly selected ──────────────────────────────
    const cloud = cloudAdapterRegistry?.get(requested as CloudProvider);
    if (cloud) {
      if (!cloud.supportedModalities.includes('text')) {
        return { error: `Provider '${requested}' does not support text generation.` };
      }
      // A cloud provider is tool-capable only if it implements the contract: the OpenAI-compatible ones
      // do (they extend the shared base), Anthropic's own wire format does not — yet.
      const cloudTools = asToolCapable(cloud);
      return {
        adapter: cloud,
        label: cloud.name,
        provider: cloud.provider,
        ...defined('toolAdapter', cloudTools),
      };
    }
    if (isCloudProviderId(requested)) {
      return {
        error: `Cloud provider '${requested}' is not configured — add an API key in the Integrations panel.`,
      };
    }

    // ── Local runtime explicitly selected ───────────────────────────────
    const match = await adapterRegistry.findModel(modelId, requested as RuntimeType);
    if (!match || match.model.modality !== 'text') {
      return { error: `No text model '${modelId}' on provider '${requested}'.` };
    }
    const chatCapable = asChatCapable(match.adapter);
    if (!chatCapable) {
      return { error: `Provider '${requested}' cannot serve text chat.` };
    }
    const connected = await adapterRegistry.ensureConnected(match.adapter);
    if (!connected) {
      return { error: `Provider '${requested}' is not reachable. Start it or choose another provider.` };
    }
    // A runtime that can answer a tool round gets one; `allowTools` is exactly that answer.
    const toolAdapter = asToolCapable(match.adapter);
    return {
      adapter: chatCapable,
      label: RUNTIME_LABELS[match.adapter.type] ?? match.adapter.type,
      provider: match.adapter.type,
      ...defined('toolAdapter', toolAdapter),
    };
  }

  // ── Legacy path: no provider supplied ────────────────────────────────
  const match = await adapterRegistry.findModel(modelId);
  const missingModelError = `No connected text model found for '${modelId}'. Download a model in Models → Catalog, or connect Ollama and pull it.`;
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
  const toolAdapter = asToolCapable(match.adapter);
  return {
    adapter: chatCapable,
    label: RUNTIME_LABELS[match.adapter.type] ?? match.adapter.type,
    provider: match.adapter.type,
    ...defined('toolAdapter', toolAdapter),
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

/**
 * The launcher's transport token from the upgrade request: the header when a
 * non-browser client sends one, otherwise the query parameter (a browser cannot
 * set headers on a WebSocket — see `services/transportSecurity.ts`).
 */
function launchTokenFromRequest(req: IncomingMessage): string | undefined {
  const header = req.headers[TRANSPORT_TOKEN_HEADER];
  if (typeof header === 'string' && header) return header;
  const url = req.url ?? '';
  const queryIndex = url.indexOf('?');
  if (queryIndex === -1) return undefined;
  return new URLSearchParams(url.slice(queryIndex + 1)).get(TRANSPORT_TOKEN_QUERY) ?? undefined;
}

export function createWebSocketServer(
  server: ReturnType<typeof createServer>,
  adapterRegistry: AdapterRegistry,
  port: string | number,
  cloudAdapterRegistry?: CloudAdapterRegistry,
) {
  const wss = new WebSocketServer({ server, path: '/ws' });

  /** Broadcast one pre-serialized frame to every open client socket. */
  const broadcast = (payload: string): void => {
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  };

  // Broadcast model download lifecycle events (progress / complete / error)
  // to every connected client. The download manager throttles progress to
  // avoid flooding clients.
  modelDownloadManager.on('event', (event: unknown) => {
    broadcast(JSON.stringify(event));
  });

  // Broadcast model load lifecycle events (loading/loaded/unloaded/error) so
  // clients can show progress for slow loads (native engines like llama.cpp
  // can take minutes on their first load instead of failing silently).
  // Defensive: test doubles of the registry may not implement these.
  for (const adapter of adapterRegistry.getAll?.() ?? []) {
    adapter.onModelStatus?.((event: RuntimeModelStatusEvent) => {
      broadcast(JSON.stringify({ type: 'model_status', payload: event }));
    });
  }

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    // Origin + Host allowlists. A WebSocket is **exempt from CORS**: the browser sends no
    // preflight and never asks the server's permission, so without this check any page on
    // any origin could hold a socket open to this server if it ever learned the token —
    // which is why the token must not be the only control (S-8 in
    // `docs/refactor/16-security-audit.md`). `isOriginAllowed` treats a missing `Origin`
    // as fine, so non-browser clients are unaffected.
    const origin = req.headers.origin;
    if (!isHostAllowed(req.headers.host) || !isOriginAllowed(typeof origin === 'string' ? origin : undefined)) {
      ws.close(1008, 'Unauthorized: origin not allowed');
      return;
    }

    // Transport guard (Step 6): the launcher's per-launch token, which is what
    // keeps any web page that knows the port from opening a socket. Independent of
    // the user session below — one is the process's secret, the other the user's.
    //
    // A **paired device** has no launcher token: a phone on the LAN opens this page from the
    // server's own origin and holds a session (or a `lofi_` token). A live credential
    // therefore satisfies the transport gate too — the same rule the API mount applies, and
    // resolved by the same function, so the two gates cannot disagree about what is a
    // credential. The Origin allowlist above still applies and is what keeps a cross-site
    // page from borrowing the socket.
    const deviceCredential = resolveBearerCredential(tokenFromRequest(req));
    if (!tokenMatches(launchTokenFromRequest(req)) && !deviceCredential) {
      ws.close(1008, 'Unauthorized: missing or invalid launch token or device credential');
      return;
    }

    // Accounts & auth (v0.2.0): when the app is in auth-enforced mode, every
    // WebSocket client must present a valid session or API token via `?token=`.
    if (isAuthEnabled()) {
      if (!deviceCredential) {
        ws.close(1008, 'Unauthorized: missing or invalid session token');
        return;
      }
      // A socket carries chat turns, which are writes. A `read`-scoped token must not reach
      // one — the HTTP gate enforces the same rule per method, and this is the only other
      // path into the same work.
      if (deviceCredential.kind === 'apiToken' && !scopeAllows(deviceCredential.apiToken.scopes, 'POST')) {
        ws.close(1008, 'Unauthorized: this API token is read-only');
        return;
      }
    }

    log.info('WebSocket client connected');

    // Sends to a socket that already closed must not throw unhandled 'error'
    // events (e.g. tokens racing a client's Stop button).
    ws.on('error', (error) => {
      log.warn({ err: error }, 'WebSocket client error');
    });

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
            // The console is the only server-side trace of failed chats; keep
            // it informative (model, requested provider, reason).
            log.warn(
              `Chat request failed for model '${payload.modelId}' (provider '${payload.provider ?? 'auto'}'): ${target.error}`,
            );
            ws.send(
              JSON.stringify({
                type: 'error',
                requestId: payload.requestId,
                error: target.error,
              }),
            );
            return;
          }

          // Closing the socket (client Stop button / navigation) aborts the
          // in-flight generation server-side instead of letting it burn CPU
          // and hold the runtime's evaluation lock invisibly.
          const controller = new AbortController();
          const abortOnClose = () => controller.abort();
          ws.once('close', abortOnClose);
          try {
            // The tool loop runs on whatever runtime can answer a tool round; the resolver decided
            // that, and passes the adapter's tool view with the target.
            await handleChatMessage(ws, payload, target.adapter, port, target.toolAdapter, {
              signal: controller.signal,
              provider: target.provider,
              adapterRegistry,
            });
          } finally {
            ws.off('close', abortOnClose);
          }
        } else if (message.type === 'group_chat') {
          const payload = message.payload as GroupChatServerRequest['payload'];

          // A room may mix runtimes: each agent's own model is resolved when its turn starts,
          // by the same resolver a single chat turn uses. The room only needs a *fallback* for a
          // model the registry cannot name — and an empty roster has nothing to run at all.
          if (payload.agents.length === 0) {
            ws.send(
              JSON.stringify({
                type: 'error',
                requestId: payload.roomId,
                error: 'This room has no agents — add at least one before starting it.',
              }),
            );
            return;
          }

          const ollama = adapterRegistry.get('ollama');
          const fallback = ollama && ollama.isConnected() ? asChatCapable(ollama) : undefined;
          const resolveTarget = (modelId: string) =>
            resolveChatTarget(adapterRegistry, cloudAdapterRegistry, { modelId }).then((target) =>
              'error' in target ? target : { adapter: target.adapter, provider: target.provider },
            );

          // Closing the socket (Stop button / navigation) ends the group loop
          // between turns instead of letting it burn CPU invisibly.
          const controller = new AbortController();
          const abortOnClose = () => controller.abort();
          ws.once('close', abortOnClose);
          try {
            await handleGroupChatMessage(ws, payload, fallback, {
              signal: controller.signal,
              ...defined('runtime', ollama?.type),
              resolveTarget,
            });
          } finally {
            ws.off('close', abortOnClose);
          }
        }
      } catch (error) {
        log.error({ err: error }, 'WebSocket message error:');
      }
    });

    ws.on('close', () => {
      log.info('WebSocket client disconnected');
    });
  });

  return wss;
}
