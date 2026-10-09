import { useQuery } from '@tanstack/react-query';
import type { Modality, ProviderDescriptor } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * The provider directory (local runtime adapters plus cloud providers with a key),
 * per modality.
 *
 * The store this replaced held a *single* `providers` array for every modality, and each
 * panel's `fetchProviders(modality)` overwrote it — so the audio panel's list and the
 * chat panel's list clobbered each other depending on which mounted last, and a panel
 * that only read the array showed whatever some other panel had fetched. The audio
 * params panel never fetched at all. Keying the cache by modality keeps the lists apart,
 * gives each panel its own fetch, and stops the refetch on every mount.
 */

export const providerKeys = {
  forModality: (modality: Modality) => ['providers', modality] as const,
};

/** The provider directory for one modality (`GET /api/providers?modality=`). */
export function useProviders(modality: Modality) {
  return useQuery({
    queryKey: providerKeys.forModality(modality),
    queryFn: () => api<ProviderDescriptor[]>(`/api/providers?modality=${modality}`),
  });
}
