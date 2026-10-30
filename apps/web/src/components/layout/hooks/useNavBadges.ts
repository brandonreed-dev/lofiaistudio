import { useMemo } from 'react';
import type { View } from '@/stores';
import { navBadges } from '../navBadges';
import { useShellCounts } from './useShellCounts';

/**
 * The sidebar's live counters.
 *
 * The reads live in `useShellCounts` (the assistant's page context derives from the same numbers);
 * this hook is only the badge mapping, so the two cannot disagree about a figure they both show.
 */
export function useNavBadges(): Partial<Record<View, string>> {
  const counts = useShellCounts();
  return useMemo(() => navBadges(counts), [counts]);
}
