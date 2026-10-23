import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppSettings, RuntimeServiceId } from '@lofiaistudio/shared';
import { useUpdateSettings } from '@/lib/queries/settings';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { serverDraftFrom, serverDraftProblem, serverPatchFromDraft, type ServerDraft } from '../serverEditorHelpers';

/**
 * The Configure tab's one writable state.
 *
 * A draft rather than a form read at submit time, because three things need it in hand: the
 * `● Unsaved` marker, the disabled Save button, and the reason a save would be refused. The
 * conversions are pure functions in `serverEditorHelpers`, so the *payload* is unit-tested
 * rather than implied by the markup.
 *
 * Seeding follows the Integrations editor's rule: the draft is re-seeded only when the
 * record's content changes **and** the user has not typed, so a refetch cannot silently
 * revert an edit.
 */
export function useServerDraft(
  service: RuntimeServiceId | null,
  settings: AppSettings | undefined,
): {
  draft: ServerDraft | null;
  patch: (partial: Partial<ServerDraft>) => void;
  dirty: boolean;
  problem: string | undefined;
  save: () => Promise<void>;
  reset: () => void;
  saving: boolean;
  error: string | undefined;
} {
  const update = useUpdateSettings();
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const [draft, setDraft] = useState<ServerDraft | null>(null);
  const [error, setError] = useState<string | undefined>(undefined);
  /** True once the user has typed, so a refetch stops re-seeding the form. */
  const touched = useRef(false);

  const seed = useCallback(() => {
    if (!service) return;
    setDraft(serverDraftFrom(service, settings));
    setError(undefined);
  }, [service, settings]);

  // Open (or switch service) → a fresh draft from the stored record.
  useEffect(() => {
    touched.current = false;
    seed();
  }, [seed]);

  // The record arriving after the form was drawn → re-seed, but never over a typed edit.
  useEffect(() => {
    if (service && draft === null) seed();
  }, [service, draft, seed]);

  const patch = useCallback((partial: Partial<ServerDraft>) => {
    touched.current = true;
    setDraft((current) => (current === null ? current : { ...current, ...partial }));
  }, []);

  const reset = useCallback(() => {
    touched.current = false;
    seed();
  }, [seed]);

  const problem = draft ? serverDraftProblem(draft) : undefined;
  // A typed key alone is a change worth saving: the patch would carry it.
  const dirty = Boolean(
    service &&
    draft &&
    (draft.apiKey.trim() !== '' || Object.keys(serverPatchFromDraft(service, draft, settings)).length > 0),
  );

  const save = useCallback(async () => {
    if (!service || !draft || problem) return;
    const body = serverPatchFromDraft(service, draft, settings);
    if (Object.keys(body).length === 0) {
      pushToast('Nothing to save.');
      return;
    }
    try {
      await update.mutateAsync(body);
      // The key was sent, so clear the field: it is write-only, and leaving the typed value
      // in the form would make it look stored when it has been written and forgotten.
      setDraft((current) => (current === null ? current : { ...current, apiKey: '' }));
      touched.current = false;
      pushToast('Saved.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save.');
    }
  }, [service, draft, problem, settings, update, pushToast]);

  return { draft, patch, dirty, problem, save, reset, saving: update.isPending, error };
}
