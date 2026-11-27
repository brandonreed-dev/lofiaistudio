// ============================================
// MCP (Model Context Protocol) host types
// ============================================

/** One tool as an MCP server's tools/list describes it. */
export interface McpToolInfo {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  /** Annotations the server declared; absent means "no claim", treated as a write. */
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
}

/** A configured stdio MCP server the Studio can spawn. */
export interface McpServerConfig {
  id: string;
  name: string;
  /** Executable path or command name, spawned without a shell. */
  command: string;
  args: string[];
  /** Working directory for the spawned process. */
  cwd?: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export type McpServerStatus = 'off' | 'connecting' | 'ready' | 'error';

/** A server's live state, as the panel and the agent runner read it. */
export interface McpServerInfo {
  id: string;
  name: string;
  status: McpServerStatus;
  toolCount: number;
  lastError?: string;
}

/** One tool call's answer, with the same honesty the Craft client keeps. */
export interface McpToolResult {
  text: string;
  isError: boolean;
  truncated: boolean;
}
