import { useCallback, useState } from 'react';
import type { Model } from '@lofiaistudio/shared';
import { useLoadModel, useUnloadModel } from '@/lib/queries/models';
import { runtimeLabel } from '../modelPanelHelpers';

export interface ModelLoadActions {
  /** The model whose load/unload is in flight, if any. */
  pendingId: string | null;
  error: string | null;
  /**
   * Run the model's real load/unload action.
   *
   * Both endpoints answer with a boolean, and `false` means the runtime refused —
   * which is worth saying out loud rather than leaving the row looking unchanged.
   */
  run: (model: Model, kind: 'load' | 'unload') => Promise<void>;
  clearError: () => void;
}

/**
 * The load/unload path, called once by the panel root and handed to the details
 * drawer.
 *
 * Load/unload is deliberately *not* offered in the installed list: half the
 * runtimes cannot honour it (see `loadSemantics`), so the action lives in the
 * drawer, where the reason can be stated next to the button.
 */
export function useModelLoadActions(): ModelLoadActions {
  const load = useLoadModel();
  const unload = useUnloadModel();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (model: Model, kind: 'load' | 'unload') => {
      setPendingId(model.id);
      setError(null);
      try {
        const accepted = kind === 'load' ? await load.mutateAsync(model) : await unload.mutateAsync(model);
        if (!accepted) {
          setError(
            `The ${runtimeLabel(model.runtime)} runtime refused to ${kind === 'load' ? 'load' : 'unload'} this model.`,
          );
        }
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : `Failed to ${kind} the model`);
      } finally {
        setPendingId(null);
      }
    },
    [load, unload],
  );

  return { pendingId, error, run, clearError: useCallback(() => setError(null), []) };
}
