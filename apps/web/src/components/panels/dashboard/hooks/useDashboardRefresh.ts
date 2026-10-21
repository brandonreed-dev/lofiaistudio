import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useConnectRuntimes } from '@/lib/queries/runtimes';

/**
 * The Dashboard's Refresh action.
 *
 * `POST /api/runtimes/connect` re-probes the configured runtimes (it does not
 * launch anything), and the query invalidations refresh what the panel renders.
 * Both the header button and the `r` hotkey use this one function.
 */
export function useDashboardRefresh() {
  const queryClient = useQueryClient();
  const { mutate: connect, isPending } = useConnectRuntimes();

  const refresh = useCallback(() => {
    connect();
    void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard-metrics'] });
    void queryClient.invalidateQueries({ queryKey: ['collection'] });
    void queryClient.invalidateQueries({ queryKey: ['runtimes'] });
  }, [connect, queryClient]);

  return { refresh, refreshing: isPending };
}
