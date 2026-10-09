import { QueryClient } from '@tanstack/react-query';

/**
 * The app's server-state cache.
 *
 * One client for the whole app, so every component that needs a server-owned list shares
 * one copy of it instead of each mounted panel re-fetching.
 *
 * Defaults chosen for a local, single-user app:
 *  - `staleTime` 30s — the server is on localhost and its data changes when the user acts,
 *    not on a schedule, so refetching on every mount is mostly noise.
 *  - `retry` 1 — a failed request usually means a runtime that is not running, which will
 *    not fix itself on the second attempt. Panels show the error and the user retries.
 *  - `refetchOnWindowFocus` off — switching back to the app is not a signal that local
 *    runtimes or models changed.
 *
 * Server state belongs here; client/UI state and streaming state stay in Zustand.
 */
export const queryDefaults = {
  staleTime: 30_000,
  retry: 1,
  refetchOnWindowFocus: false,
} as const;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { ...queryDefaults },
  },
});
