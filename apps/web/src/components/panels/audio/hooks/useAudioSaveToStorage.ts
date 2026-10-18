import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api';
import { uploadToStorage } from '@/lib/services/storageUpload';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useStorageStore } from '@/stores/storageStore';

/** Where recordings are filed inside a source, matching the Storage panel. */
const AUDIO_FOLDER = 'audio';

export interface AudioSaveToStorageState {
  saving: boolean;
  /** False when the install has no storage source at all. */
  canSave: boolean;
  save: (audio: { id: string; url: string; filename: string }) => Promise<boolean>;
}

/**
 * "Save WAV to Storage" — copies a generated clip into a Storage source through
 * `POST /api/storage/upload/:sourceId` (the same endpoint the Storage panel's own
 * upload uses), so the file lands where the user's files actually live rather
 * than in a downloads folder.
 *
 * The target is the Storage panel's active source; when none has been chosen yet
 * the sources are loaded once and the first existing one is used. Every failure
 * is reported — a silent no-op would look like the file was saved.
 */
export function useAudioSaveToStorage(): AudioSaveToStorageState {
  const sources = useStorageStore((s) => s.sources);
  const activeSourceId = useStorageStore((s) => s.activeSourceId);
  const isLoadingSources = useStorageStore((s) => s.isLoadingSources);
  const loadSources = useStorageStore((s) => s.loadSources);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const [saving, setSaving] = useState(false);
  const requestedSources = useRef(false);

  useEffect(() => {
    if (requestedSources.current || sources.length > 0 || isLoadingSources) return;
    requestedSources.current = true;
    void loadSources();
  }, [isLoadingSources, loadSources, sources.length]);

  const save = useCallback(
    async (audio: { id: string; url: string; filename: string }) => {
      setSaving(true);
      try {
        let sourceId = activeSourceId;
        if (!sourceId) {
          await loadSources();
          const state = useStorageStore.getState();
          sourceId =
            state.activeSourceId ?? state.sources.find((source) => source.exists)?.id ?? state.sources[0]?.id ?? null;
        }
        if (!sourceId) {
          pushToast('No storage source is configured — add one in Storage first.');
          return false;
        }
        const label = useStorageStore.getState().sources.find((source) => source.id === sourceId)?.label ?? sourceId;

        const response = await fetch(audio.url);
        if (!response.ok) throw new Error(`Could not read the audio (${response.status})`);
        const blob = await response.blob();

        const uploaded = await uploadToStorage({
          sourceId,
          file: blob,
          filename: audio.filename,
          subPath: AUDIO_FOLDER,
        });
        pushToast(`Saved ${uploaded.name} to ${label}`);
        return true;
      } catch (error) {
        pushToast(
          error instanceof ApiError ? error.message : error instanceof Error ? error.message : 'Save to Storage failed',
        );
        return false;
      } finally {
        setSaving(false);
      }
    },
    [activeSourceId, loadSources, pushToast],
  );

  return { saving, canSave: sources.length > 0 || Boolean(activeSourceId), save };
}
