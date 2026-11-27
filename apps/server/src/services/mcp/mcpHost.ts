import type { McpServerConfig, McpServerInfo, McpServerStatus, McpToolInfo, McpToolResult } from '@lofiaistudio/shared';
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

interface Session {
  config: McpServerConfig;
  client: CraftClient;
  status: McpServerStatus;
  toolCount: number;
  lastError?: string;
}

const sessions = new Map<string, Session>();

function toolInfo(tool: {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}): McpToolInfo {
  return {
    name: tool.name,
    ...(tool.title ? { title: tool.title } : {}),
    ...(tool.description ? { description: tool.description } : {}),
    ...(tool.inputSchema ? { inputSchema: tool.inputSchema } : {}),
  };
}

/** A session's state, or the stored config's quiet state before anything was spawned. */
export function serverInfo(id: string): McpServerInfo | undefined {
  const config = mcpServerRepository.list().find((entry) => entry.id === id);
  if (!config) return undefined;
  const session = sessions.get(id);
  return {
    id,
    name: config.name,
    status: session?.status ?? (config.enabled ? 'off' : 'off'),
    toolCount: session?.toolCount ?? 0,
    ...(session?.lastError ? { lastError: session.lastError } : {}),
  };
}

async function connect(config: McpServerConfig): Promise<Session> {
  const existing = sessions.get(config.id);
  if (existing && existing.status === 'ready') return existing;
  existing?.client.dispose();
  sessions.delete(config.id);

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

/** Enabled servers with a ready session, for the agent tool loop. */
export async function agentServers(): Promise<McpAgentServer[]> {
  const servers: McpAgentServer[] = [];
  for (const config of mcpServerRepository.list().filter((entry) => entry.enabled)) {
    try {
      const session = await connect(config);
      servers.push({
        id: config.id,
        name: config.name,
        tools: session.client.tools().map(toolInfo),
      });
    } catch (error) {
      log.warn(
        `MCP server ${config.name} is unavailable for agents: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return servers;
}

export function disposeAll(): void {
  for (const session of sessions.values()) session.client.dispose();
  sessions.clear();
}
