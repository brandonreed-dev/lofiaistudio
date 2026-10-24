import { useQuery } from '@tanstack/react-query';
import type { LicenseFacts } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * The build's own licence, as the server can prove it.
 *
 * Server state — the server is the only party that can read the repository root — so it lives
 * in the query cache rather than Zustand, the `useStoragePaths` precedent.
 *
 * `staleTime: Infinity` is the one deliberate departure from the app defaults: the manifest
 * and the `LICENSE` file do not change while the app is open, so a refetch could only ever
 * return the same bytes. A failure is still retried once by the shared default, and the panel
 * falls back to the shared `PROJECT_INFO` when it stays failed.
 */
export const licenseKeys = {
  facts: ['license'] as const,
};

export function useLicenseFacts() {
  return useQuery({
    queryKey: licenseKeys.facts,
    queryFn: () => api<LicenseFacts>('/api/license'),
    staleTime: Infinity,
  });
}
