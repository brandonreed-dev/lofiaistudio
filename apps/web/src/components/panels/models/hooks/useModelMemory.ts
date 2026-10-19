import { useMemo } from 'react';
import { useRuntimes } from '@/lib/queries/runtimes';
import { runtimeMemory } from '../modelPanelHelpers';
import type { RuntimeMemory } from '../types';

/**
 * The memory figure for the stat row.
 *
 * Deliberately the runtime's own number, not the machine's: only ComfyUI reports
 * `vramUsage`/`vramTotal` (via its `/system_stats`), so when no runtime reports
 * one the card says so rather than drawing a bar from a figure nobody sent —
 * the mock's hard-coded `32 GB` with per-model segments is not something the
 * data supports.
 */
export function useModelMemory(): RuntimeMemory | null {
  const { data: runtimes = [] } = useRuntimes();
  return useMemo(() => runtimeMemory(runtimes), [runtimes]);
}
