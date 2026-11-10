import type { CraftToolInfo, CraftToolResult } from '@lofiaistudio/shared';

/**
 * The MCP client: JSON-RPC 2.0 over a line transport.
 *
 * **Why hand-rolled rather than `@modelcontextprotocol/sdk`.** The wire is newline-delimited
 * JSON-RPC over a pipe — the same shape `adapters/sse.ts` parses for six adapters, and the same
 * choice `services/social/xClient.ts` made for OAuth 1.0a. A dependency would buy type definitions
 * we already have from the schemas the server sends, and cost a second `zod` boundary plus its own
 * release cadence.
 *
 * **Why the transport is a parameter.** Everything with an outside effect is injected, so a test
 * drives every branch — a server→client request, an unknown notification, an error frame, a
 * timeout, a close mid-call — without spawning a process (the `processSupervisor` split).
 *
 * Three rules this module keeps:
 *
 * 1. **A line that is not JSON is ignored, not fatal.** A CLI may print a banner before the
 *    protocol starts; treating that as a protocol error would make a healthy app look broken.
 * 2. **A server→client request gets `-32601`.** These CLIs do not implement `roots` or `sampling`,
 *    but a server that asks must get an answer rather than a hang.
 * 3. **Every pending call is settled.** A timeout rejects it; a close rejects all of them with the
 *    peer's stderr tail. A promise with no owner is how a Stop button stops working.
 */

/** The protocol version this client asks for. The server may answer with another, which we accept. */
export const CRAFT_PROTOCOL_VERSION = '2025-06-18';

/**
 * What this client calls itself.
 *
 * `version` is informational to the server. Nothing in this repo has a build-time define
 * (`docs/settings.md`), and the surface that reports the real version is the License panel reading
 * the manifest — so an unknown version is `0.0.0` rather than a literal that goes stale.
 */
export const CRAFT_CLIENT_INFO = {
  name: 'lofi-ai-studio',
  version: process.env['npm_package_version'] ?? '0.0.0',
} as const;

/** Default per-request timeout. `tools/call` gets its own, because a render is not a list. */
export const DEFAULT_REQUEST_TIMEOUT_MS = 20_000;
export const DEFAULT_CALL_TIMEOUT_MS = 120_000;

/**
 * How much of a tool's answer is kept.
 *
 * A `render_preview` or a `doc_inspect` on a layered document can be megabytes, and the result is
 * fed to a model and stored in a transcript. The cap is stated rather than silent: the result
 * carries `truncated`, so a caller cannot mistake half a document for the whole one.
 */
export const MAX_RESULT_CHARS = 200_000;

/** What the server says about itself. Loose: only `name` is depended on. */
export interface CraftServerInfo {
  name?: string;
  version?: string;
  protocolVersion?: string;
  instructions?: string;
}

/** The transport the client speaks over. `craftTransport.ts` supplies the spawned one. */
export interface CraftTransport {
  /** Send one JSON-RPC message. Throws only if the peer is already gone. */
  send(message: unknown): void;
  /** Register the line handler; the returned function unsubscribes. */
  onLine(handler: (line: string) => void): () => void;
  /** Register the close handler; the returned function unsubscribes. */
  onClose(handler: (error?: Error) => void): () => void;
  /** Stop the peer and release what it holds. Idempotent. */
  close(): void;
  /** The last lines the peer wrote to stderr, for a failure message. */
  stderrTail(): string[];
}

export interface CraftClient {
  /** Perform the handshake. Safe to await more than once; a failure is not cached. */
  initialize(): Promise<CraftServerInfo>;
  /** `tools/list`, cached after the first call. */
  listTools(): Promise<CraftToolInfo[]>;
  /** The tools already read, without a round trip. */
  tools(): CraftToolInfo[];
  /** What `initialize` reported, once it has. */
  serverInfo(): CraftServerInfo | undefined;
  /** `tools/call` for one tool. */
  callTool(name: string, args?: Record<string, unknown>): Promise<CraftToolResult>;
  /** Close the transport and reject anything in flight. Idempotent. */
  dispose(): void;
  readonly closed: boolean;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** One content block from a `tools/call` answer, narrowed to what we read. */
interface ContentBlock {
  type?: unknown;
  text?: unknown;
}

/** A JSON-RPC error frame, as the transport hands it over. */
interface RpcErrorFrame {
  code?: unknown;
  message?: unknown;
}

export interface CraftClientOptions {
  requestTimeoutMs?: number;
  callTimeoutMs?: number;
  maxResultChars?: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createCraftClient(transport: CraftTransport, options: CraftClientOptions = {}): CraftClient {
  const requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const callTimeoutMs = options.callTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS;
  const maxResultChars = options.maxResultChars ?? MAX_RESULT_CHARS;

  let nextId = 1;
  let closed = false;
  let initialized: Promise<CraftServerInfo> | undefined;
  let info: CraftServerInfo | undefined;
  let cachedTools: CraftToolInfo[] | undefined;

  const pending = new Map<number, Pending>();

  /** Reject everything in flight, naming why. The stderr tail is usually the whole explanation. */
  function failAll(reason: string): void {
    const detail = transport.stderrTail().slice(-5).join('\n').trim();
    const message = detail ? `${reason}\n${detail}` : reason;
    for (const [id, entry] of pending) {
      clearTimeout(entry.timer);
      pending.delete(id);
      entry.reject(new Error(message));
    }
  }

  /** Send one request and settle it from the id-matched answer. */
  function request(method: string, params: Record<string, unknown>, timeoutMs: number): Promise<unknown> {
    if (closed) return Promise.reject(new Error('The Craft session is closed.'));

    const id = nextId;
    nextId += 1;

    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method} did not answer within ${Math.round(timeoutMs / 1000)} s.`));
      }, timeoutMs);
      // A pending call must not hold the process open on its own; the transport owns the handles.
      (timer as { unref?: () => void }).unref?.();

      pending.set(id, { resolve, reject, timer });

      try {
        transport.send({ jsonrpc: '2.0', id, method, params });
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(new Error(`Could not send ${method}: ${errorMessage(error)}`));
      }
    });
  }

  /** A notification has no id and no answer. */
  function notify(method: string, params: Record<string, unknown> = {}): void {
    if (closed) return;
    try {
      transport.send({ jsonrpc: '2.0', method, params });
    } catch {
      // A notification nobody answers is not worth failing a handshake over; the next request will
      // fail with the real reason if the peer is truly gone.
    }
  }

  /** Settle a response frame. Returns false when the frame is not a response. */
  function settle(message: Record<string, unknown>): boolean {
    const id = message['id'];
    if (typeof id !== 'number') return false;
    const entry = pending.get(id);
    if (!entry) return true; // a duplicate, or a late answer for a call that timed out
    pending.delete(id);
    clearTimeout(entry.timer);

    if ('error' in message) {
      const frame = (message['error'] ?? {}) as RpcErrorFrame;
      const code = typeof frame.code === 'number' ? ` (${frame.code})` : '';
      const text = typeof frame.message === 'string' ? frame.message : 'the server refused the call';
      entry.reject(new Error(`${text}${code}`));
      return true;
    }
    entry.resolve(message['result']);
    return true;
  }

  const offLine = transport.onLine((line) => {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return; // a banner, a progress line, or a truncated write — not a protocol error
    }
    if (typeof message !== 'object' || message === null) return;
    const record = message as Record<string, unknown>;

    if (settle(record)) return;

    if (typeof record['method'] === 'string' && record['id'] !== undefined) {
      // A server→client request must be answered; a notification is simply ignored.
      try {
        transport.send({
          jsonrpc: '2.0',
          id: record['id'],
          error: { code: -32601, message: `Unsupported client method: ${record['method']}` },
        });
      } catch {
        // The peer is gone; the close handler reports it.
      }
    }
  });

  const offClose = transport.onClose((error) => {
    closed = true;
    failAll(error ? `The Craft app closed: ${error.message}` : 'The Craft app closed its session.');
  });

  /**
   * The handshake, once.
   *
   * `notifications/initialized` is sent before the promise resolves, because a server is entitled to
   * refuse every request until it arrives. A failure clears the cache, so a retry after the app
   * starts is a retry rather than a permanently poisoned session.
   */
  async function handshake(): Promise<CraftServerInfo> {
    if (info) return info;
    if (initialized) return initialized;

    const attempt = (async (): Promise<CraftServerInfo> => {
      const result = await request(
        'initialize',
        { protocolVersion: CRAFT_PROTOCOL_VERSION, capabilities: {}, clientInfo: CRAFT_CLIENT_INFO },
        requestTimeoutMs,
      );
      const record = (typeof result === 'object' && result !== null ? result : {}) as Record<string, unknown>;
      const server = (
        typeof record['serverInfo'] === 'object' && record['serverInfo'] !== null ? record['serverInfo'] : {}
      ) as Record<string, unknown>;

      const reported: CraftServerInfo = {
        ...(typeof server['name'] === 'string' ? { name: server['name'] } : {}),
        ...(typeof server['version'] === 'string' ? { version: server['version'] } : {}),
        // The server's version wins: it is the one that will parse what we send next.
        ...(typeof record['protocolVersion'] === 'string' ? { protocolVersion: record['protocolVersion'] } : {}),
        ...(typeof record['instructions'] === 'string' ? { instructions: record['instructions'] } : {}),
      };

      notify('notifications/initialized');
      info = reported;
      return reported;
    })();

    initialized = attempt;
    try {
      return await attempt;
    } catch (error) {
      initialized = undefined;
      throw error;
    }
  }

  return {
    get closed() {
      return closed;
    },

    serverInfo: () => info,
    tools: () => cachedTools ?? [],

    initialize: () => handshake(),

    async listTools() {
      if (cachedTools) return cachedTools;
      await handshake();
      const result = await request('tools/list', {}, requestTimeoutMs);
      const record = (typeof result === 'object' && result !== null ? result : {}) as Record<string, unknown>;
      const raw = Array.isArray(record['tools']) ? record['tools'] : [];

      cachedTools = raw.flatMap((entry): CraftToolInfo[] => {
        if (typeof entry !== 'object' || entry === null) return [];
        const tool = entry as Record<string, unknown>;
        if (typeof tool['name'] !== 'string' || !tool['name']) return [];
        const annotations =
          typeof tool['annotations'] === 'object' && tool['annotations'] !== null
            ? (tool['annotations'] as CraftToolInfo['annotations'])
            : undefined;
        const inputSchema =
          typeof tool['inputSchema'] === 'object' && tool['inputSchema'] !== null
            ? (tool['inputSchema'] as Record<string, unknown>)
            : undefined;
        return [
          {
            name: tool['name'],
            ...(typeof tool['title'] === 'string' ? { title: tool['title'] } : {}),
            ...(typeof tool['description'] === 'string' ? { description: tool['description'] } : {}),
            ...(inputSchema ? { inputSchema } : {}),
            ...(annotations ? { annotations } : {}),
          },
        ];
      });
      return cachedTools;
    },

    async callTool(name, args = {}) {
      await handshake();
      const result = await request('tools/call', { name, arguments: args }, callTimeoutMs);
      return normaliseResult(result, maxResultChars);
    },

    dispose() {
      if (closed) return;
      closed = true;
      offLine();
      offClose();
      failAll('The Craft session was closed.');
      transport.close();
    },
  };
}

/**
 * Turn a `tools/call` answer into text.
 *
 * A non-text block is named rather than dropped (`[image]`): PhotoCraft's `render_preview` returns
 * one, and a caller that saw an empty string would think the call failed.
 */
function normaliseResult(result: unknown, maxChars: number): CraftToolResult {
  const record = (typeof result === 'object' && result !== null ? result : {}) as Record<string, unknown>;
  const blocks = Array.isArray(record['content']) ? (record['content'] as ContentBlock[]) : [];

  const parts: string[] = [];
  for (const block of blocks) {
    if (typeof block !== 'object' || block === null) continue;
    if (typeof block.text === 'string') parts.push(block.text);
    else if (typeof block.type === 'string') parts.push(`[${block.type}]`);
  }

  // A structured answer with no text block is still an answer.
  if (parts.length === 0 && record['structuredContent'] !== undefined) {
    try {
      parts.push(JSON.stringify(record['structuredContent'], null, 2));
    } catch {
      parts.push('[unserialisable structured content]');
    }
  }

  const joined = parts.join('\n');
  const truncated = joined.length > maxChars;
  return {
    text: truncated ? `${joined.slice(0, maxChars)}\n…[truncated ${joined.length - maxChars} characters]` : joined,
    isError: record['isError'] === true,
    truncated,
  };
}
