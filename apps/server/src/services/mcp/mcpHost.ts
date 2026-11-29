import {
  craftToolNeedsApproval,
  type McpServerConfig,
  type McpServerInfo,
  type McpServerStatus,
  type McpToolInfo,
  type McpToolResult,
} from '@lofiaistudio/shared';
import { createCraftClient, type CraftClient } from '../craft/craftClient.js';
import { spawnCraftTransport } from '../craft/craftTransport.js';
import { mcpServerRepository } from '../repositories/index.js';
import { createLogger } from '../logger.js';

/**
 * The generic MCP host: spawns configured stdio servers and speaks JSON-RPC 2.0 over their pipe.
 *
 * The Craft suite already owned a transport and a client for exactly this wire protocol, so this
 * module is a registry around them rather than a second implementation. Each session is spawned on
 * demand and holds its tools; a server that fails to initialise reports the stderr tail instead of
 * a bare ENOENT.
 */
const log = createLogger('mcp');

export interface McpAgentServer {
  id: string;
  name: string;
  tools: McpToolInfo[];
}

/** One server an agent asked for but cannot call this turn, with the reason to relay. */
export interface UnavailableMcpServer {
  id: string;
  name: string;
  reason: string;
}

export interface McpAgentReport {
  servers: McpAgentServer[];
  unavailable: UnavailableMcpServer[];
}

interface Session {
  config: McpServerConfig;
  client: CraftClient;
  status: McpServerStatus;
  toolCount: number;
  lastError?: string;
}

const sessions = new Map<string, Session>();

/**
 * The last start failure per server.
 *
 * A failed session is deleted so the next attempt starts clean, but deleting it also erased the only
 * place the reason lived — the row went back to `off` and the user had to remember a toast. This map
 * is a **report**, not a session: a successful connect clears it, and it is never used to dispatch.
 */
const failures = new Map<string, string>();

function toolInfo(tool: {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  annotations?: McpToolInfo['annotations'];
}): McpToolInfo {
  /**
   * The MCP spec carries hints inside `annotations`. `craftClient` already normalises that shape;
   * older servers also put the hints at the top level. Both are copied, because dropping `annotations`
   * here made every MCP tool look unannotated — and an unannotated tool is deliberately a write.
   */
  const annotations =
    tool.annotations ??
    (tool.readOnlyHint !== undefined || tool.destructiveHint !== undefined || tool.idempotentHint !== undefined
      ? {
          ...(tool.readOnlyHint !== undefined ? { readOnlyHint: tool.readOnlyHint } : {}),
          ...(tool.destructiveHint !== undefined ? { destructiveHint: tool.destructiveHint } : {}),
          ...(tool.idempotentHint !== undefined ? { idempotentHint: tool.idempotentHint } : {}),
        }
      : undefined);
  return {
    name: tool.name,
    ...(tool.title ? { title: tool.title } : {}),
    ...(tool.description ? { description: tool.description } : {}),
    ...(tool.inputSchema ? { inputSchema: tool.inputSchema } : {}),
    ...(tool.readOnlyHint !== undefined ? { readOnlyHint: tool.readOnlyHint } : {}),
    ...(tool.destructiveHint !== undefined ? { destructiveHint: tool.destructiveHint } : {}),
    ...(tool.idempotentHint !== undefined ? { idempotentHint: tool.idempotentHint } : {}),
    ...(annotations ? { annotations } : {}),
  };
}

/** A session's state, or the stored config's quiet state before anything was spawned. */
export function serverInfo(id: string): McpServerInfo | undefined {
  const config = mcpServerRepository.list().find((entry) => entry.id === id);
  if (!config) return undefined;
  const session = sessions.get(id);
  if (!session) {
    const failure = failures.get(id);
    return {
      id,
      name: config.name,
      status: failure ? 'error' : 'off',
      toolCount: 0,
      ...(failure ? { lastError: failure } : {}),
    };
  }
  return {
    id,
    name: config.name,
    status: session.status,
    toolCount: session.toolCount,
    ...(session.lastError ? { lastError: session.lastError } : {}),
  };
}

/** Every configured server's live state, for the agent editor's status column. */
export function serverInfos(): McpServerInfo[] {
  return mcpServerRepository
    .list()
    .map((config) => serverInfo(config.id))
    .filter((info): info is McpServerInfo => Boolean(info));
}

async function connect(config: McpServerConfig): Promise<Session> {
  const existing = sessions.get(config.id);
  if (existing && existing.status === 'ready') return existing;
  existing?.client.dispose();
  sessions.delete(config.id);
  // A new attempt supersedes the last failure; only a new failure should set it.
  failures.delete(config.id);

  const session: Session = { config, client: null as unknown as CraftClient, status: 'connecting', toolCount: 0 };
  sessions.set(config.id, session);

  const transport = spawnCraftTransport(config.command, config.args, config.cwd ? { cwd: config.cwd } : {});
  const client = createCraftClient(transport);
  session.client = client;
  try {
    await client.initialize();
    const tools = await client.listTools();
    session.status = 'ready';
    session.toolCount = tools.length;
    delete session.lastError;
    return session;
  } catch (error) {
    session.status = 'error';
    session.lastError = error instanceof Error ? error.message : String(error);
    const stderr = transport.stderrTail().join(' | ');
    if (stderr) session.lastError = `${session.lastError} (${stderr})`;
    failures.set(config.id, session.lastError);
    client.dispose();
    sessions.delete(config.id);
    throw new Error(session.lastError);
  }
}

async function ensure(id: string): Promise<Session> {
  const existing = sessions.get(id);
  if (existing?.status === 'ready') return existing;
  const config = mcpServerRepository.list().find((entry) => entry.id === id);
  if (!config) throw new Error(`Unknown MCP server: ${id}`);
  if (!config.enabled) throw new Error(`MCP server ${config.name} is disabled.`);
  return connect(config);
}

export async function connectServer(id: string): Promise<McpServerInfo> {
  const config = mcpServerRepository.list().find((entry) => entry.id === id);
  if (!config) throw new Error(`Unknown MCP server: ${id}`);
  await connect(config);
  return serverInfo(id)!;
}

export function disconnectServer(id: string): void {
  failures.delete(id);
  const session = sessions.get(id);
  if (session) {
    session.client.dispose();
    sessions.delete(id);
  }
}

export async function listTools(id: string): Promise<McpToolInfo[]> {
  const session = await ensure(id);
  return session.client.tools().map(toolInfo);
}

export async function callTool(id: string, tool: string, args?: Record<string, unknown>): Promise<McpToolResult> {
  const session = await ensure(id);
  const result = await session.client.callTool(tool, args);
  return { text: result.text, isError: result.isError, truncated: result.truncated };
}

/**
 * The servers an agent may call, and the ones it asked for but cannot.
 *
 * `ids` is the agent's own grant: an array restricts the list, `undefined` keeps the legacy behaviour
 * (every enabled server), and `[]` means none. A failure is carried back as a reason instead of being
 * logged and forgotten — the capability prompt is what lets the agent say *why* Unity MCP is absent.
 */
export async function agentServerReport(ids?: string[]): Promise<McpAgentReport> {
  let all: McpServerConfig[];
  try {
    all = mcpServerRepository.list();
  } catch (error) {
    // A directory read that fails is **no tools**, not a failed run: a room or a schedule must not
    // die because the MCP collection could not be read.
    log.warn(`MCP servers could not be read: ${error instanceof Error ? error.message : String(error)}`);
    return { servers: [], unavailable: [] };
  }
  const candidates =
    ids === undefined ? all.filter((entry) => entry.enabled) : all.filter((entry) => ids.includes(entry.id));
  const servers: McpAgentServer[] = [];
  const unavailable: UnavailableMcpServer[] = [];

  if (ids !== undefined) {
    for (const id of ids) {
      if (all.some((entry) => entry.id === id)) continue;
      unavailable.push({ id, name: id, reason: 'no such MCP server is configured.' });
    }
  }

  for (const config of candidates) {
    if (!config.enabled) {
      unavailable.push({ id: config.id, name: config.name, reason: 'disabled in the MCP server settings.' });
      continue;
    }
    try {
      const session = await connect(config);
      servers.push({
        id: config.id,
        name: config.name,
        tools: session.client.tools().map(toolInfo),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      unavailable.push({ id: config.id, name: config.name, reason });
      log.warn(`MCP server ${config.name} is unavailable for agents: ${reason}`);
    }
  }
  return { servers, unavailable };
}

/** Enabled servers with a ready session, for callers that only need the successful half. */
export async function agentServers(): Promise<McpAgentServer[]> {
  return (await agentServerReport()).servers;
}

/**
 * Narrow servers to the tools a surface with **no approver** may call.
 *
 * The same rule Craft uses: an unannotated tool is a write, because silence is not a promise. A
 * server left with no reading tools contributes nothing at all, so a room or a schedule never sees a
 * call it would only skip.
 */
export function readOnlyMcpServers(servers: readonly McpAgentServer[]): McpAgentServer[] {
  return servers
    .map((server) => ({
      ...server,
      tools: server.tools.filter((tool) => !craftToolNeedsApproval(tool)),
    }))
    .filter((server) => server.tools.length > 0);
}

export function disposeAll(): void {
  for (const session of sessions.values()) session.client.dispose();
  sessions.clear();
  failures.clear();
}
