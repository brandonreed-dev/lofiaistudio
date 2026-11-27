import { useQuery } from '@tanstack/react-query';
import type { McpServerConfig } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/** The MCP host's server state. */
export const mcpKeys = {
  servers: ['mcp-servers'] as const,
};

/** Configured stdio MCP servers, as the agent editor and the docs describe them. */
export function useMcpServers() {
  return useQuery({
    queryKey: mcpKeys.servers,
    queryFn: () => api<McpServerConfig[]>('/api/mcp/servers'),
  });
}
