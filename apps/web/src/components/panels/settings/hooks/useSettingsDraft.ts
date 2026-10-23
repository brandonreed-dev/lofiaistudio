import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppSettings } from '@lofiaistudio/shared';
import { useUpdateSettings } from '@/lib/queries/settings';
import { useAppStore } from '@/stores/appStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { defaultsDraft, draftFromSettings, draftDirty, settingsPatchFromDraft } from '../settingsHelpers';
import type { SettingsDraft } from '../types';

/**
 * The panel's one writable state.
 *
 * The draft model, for the reasons the Agents, Jobs and Integrations editors give: a live
 * theme preview, an unsaved marker, `Ctrl+S` and a discard guard all need the form in hand,
 * and the mock's floating bar is the whole point of its layout. What it buys here
 * specifically is that **Save is one request carrying only what changed**
 * (`settingsPatchFromDraft`), instead of the five per-section writes the old panel made.
 *
 * Three rules worth knowing:
 *
 * - **A refetch cannot revert an edit.** The draft re-seeds from the record only while the
 *   user has not typed, so a background refetch (or another panel's write) never silently
 *   discards what is on screen.
 * - **The theme previews live.** Choosing Dark applies it immediately through the shell,
 *   while the *stored* value waits for Save — which is exactly what the unsaved bar reports.
 *   Discard puts the theme back.
 * - **A refused save is reported.** The server validates the patch and answers a 400 with a
 *   readable message (a relative models directory, a theme outside the union); that message
 *   is surfaced rather than swallowed.
 */
export function useSettingsDraft(settings: AppSettings | undefined) {
  const updateSettings = useUpdateSettings();
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const setTheme = useAppStore((state) => state.setTheme);

  const saved = useMemo(() => draftFromSettings(settings), [settings]);
  const [draft, setDraft] = useState<SettingsDraft>(saved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const touched = useRef(false);

  useEffect(() => {
    if (!touched.current) setDraft(saved);
  }, [saved]);

  const patch = useCallback(
    (next: Partial<SettingsDraft>) => {
      touched.current = true;
      setError(null);
      setDraft((current) => ({ ...current, ...next }));
      // The shell owns theming, so a theme change is previewed as soon as it is chosen.
      if (next.theme) setTheme(next.theme);
    },
    [setTheme],
  );

  const discard = useCallback(() => {
    touched.current = false;
    setError(null);
    setDraft(saved);
    setTheme(saved.theme);
  }, [saved, setTheme]);

  const reset = useCallback(() => {
    const defaults = defaultsDraft();
    touched.current = true;
    setError(null);
    setDraft(defaults);
    setTheme(defaults.theme);
  }, [setTheme]);

  const applyImport = useCallback(
    (next: SettingsDraft) => {
      touched.current = true;
      setError(null);
      setDraft(next);
      setTheme(next.theme);
    },
    [setTheme],
  );

  const dirty = draftDirty(draft, saved);

  const save = useCallback(async () => {
    const body = settingsPatchFromDraft(draft, saved);
    if (Object.keys(body).length === 0) return;

    setSaving(true);
    setError(null);
    try {
      await updateSettings.mutateAsync(body);
      touched.current = false;
      // Weights are large, so a moved models directory is the one change that needs the
      // server restarted before the built-in engines read it.
      pushToast(
        'modelsDir' in body
          ? 'Settings saved — restart the server so the built-in engines use the new models directory.'
          : 'Settings saved',
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The settings could not be saved.');
    } finally {
      setSaving(false);
    }
  }, [draft, pushToast, saved, updateSettings]);

  return { draft, saved, patch, dirty, saving, error, save, discard, reset, applyImport };
}
