import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { McpServerConfig, McpServerInfo, McpToolInfo } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/** The MCP host's server state. */
export const mcpKeys = {
  servers: ['mcp-servers'] as const,
  statuses: ['mcp-servers', 'status'] as const,
  tools: (id: string) => ['mcp-servers', id, 'tools'] as const,
};

/** Configured stdio MCP servers, as the agent editor and the docs describe them. */
export function useMcpServers() {
  return useQuery({
    queryKey: mcpKeys.servers,
    queryFn: () => api<McpServerConfig[]>('/api/mcp/servers'),
  });
}

/** The live state of every configured server (`off`, `connecting`, `ready`, `error`). */
export function useMcpStatuses(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: mcpKeys.statuses,
    queryFn: () => api<McpServerInfo[]>('/api/mcp/servers/status'),
    enabled: options.enabled ?? true,
  });
}

/** The tools a connected server offers; used by the editor's Test action. */
export function useMcpTools(id: string, enabled: boolean) {
  return useQuery({
    queryKey: mcpKeys.tools(id),
    queryFn: () => api<{ tools: McpToolInfo[] }>(`/api/mcp/servers/${encodeURIComponent(id)}/tools`),
    enabled: enabled && Boolean(id),
  });
}

/** What the connect dialog posts. The server adds `id`, `createdAt` and `updatedAt`. */
export interface McpServerDraft {
  name: string;
  command: string;
  args: string[];
  cwd?: string;
  enabled: boolean;
}

function useInvalidateMcp() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: mcpKeys.servers });
    void queryClient.invalidateQueries({ queryKey: mcpKeys.statuses });
  };
}

export function useConnectMcpServer() {
  const invalidate = useInvalidateMcp();
  return useMutation({
    mutationFn: (id: string) =>
      api<McpServerInfo>(`/api/mcp/servers/${encodeURIComponent(id)}/connect`, { method: 'POST' }),
    onSuccess: invalidate,
  });
}

export function useDisconnectMcpServer() {
  const invalidate = useInvalidateMcp();
  return useMutation({
    mutationFn: (id: string) =>
      api<McpServerInfo | true>(`/api/mcp/servers/${encodeURIComponent(id)}/disconnect`, { method: 'POST' }),
    onSuccess: invalidate,
  });
}

export function useCreateMcpServer() {
  const invalidate = useInvalidateMcp();
  return useMutation({
    mutationFn: (draft: McpServerDraft) =>
      api<McpServerConfig>('/api/mcp/servers', { method: 'POST', body: JSON.stringify(draft) }),
    onSuccess: invalidate,
  });
}

export function useUpdateMcpServer() {
  const invalidate = useInvalidateMcp();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<McpServerDraft> }) =>
      api<McpServerConfig>(`/api/mcp/servers/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      }),
    onSuccess: invalidate,
  });
}

export function useDeleteMcpServer() {
  const invalidate = useInvalidateMcp();
  return useMutation({
    mutationFn: (id: string) => api(`/api/mcp/servers/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}
