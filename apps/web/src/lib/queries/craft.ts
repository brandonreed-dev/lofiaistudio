import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CraftAppsResponse, CraftAppState } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/** The Craft directory read. One key, so a save or a connect can invalidate exactly it. */
export const craftKeys = {
  apps: ['craft-apps'] as const,
};

/**
 * Every ArtCraft/MCP app, with the integration flag **in the body**.
 *
 * Lives in `lib/queries` rather than the Integrations panel because the Agent editor reads the
 * same rows to grant access; the two surfaces must share one cache entry, not two fetches.
 */
export function useCraftApps() {
  return useQuery({
    queryKey: craftKeys.apps,
    queryFn: () => api<CraftAppsResponse>('/api/craft/apps'),
  });
}

/**
 * Open one app's session now.
 *
 * The agent path opens explicit grants on its own, but this is the manual equivalent the editor
 * offers: it makes the row say `ready` (and its tool count real) without waiting for a chat turn.
 */
export function useConnectCraftApp() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<CraftAppState>(`/api/craft/apps/${encodeURIComponent(id)}/connect`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: craftKeys.apps }),
  });
}
