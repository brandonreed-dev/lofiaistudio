import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import type { StorageFileInfo } from '@lofiaistudio/shared';
import { useAppDialog } from '@/components/ui/dialog';
import { useDeleteStorageFiles, useUploadStorageFiles } from '@/lib/queries/storage';
import { saveBlob } from '@/lib/services/downloadFile';
import { pathForView } from '@/routes/routePaths';
import { useOrchestrationStore, useStorageStore } from '@/stores';
import { capabilitiesFor, storageFileUrl } from '../storageHelpers';

/**
 * The router state key each handoff target reads.
 *
 * These are the three existing cross-panel contracts: the Image, Video and 3D
 * panels each register an incoming URL as a history entry on arrival
 * (`previewImageUrl` / `previewVideoUrl` / `previewModelUrl`). Nothing new is
 * invented here, and audio has no such contract — which is why a handoff is only
 * offered for the three categories that have one.
 */
const HANDOFF_STATE_KEY = {
  image: 'previewImageUrl',
  video: 'previewVideoUrl',
  '3d': 'previewModelUrl',
} as const;

const HANDOFF_NAME_KEY = {
  image: 'previewImageName',
  video: 'previewVideoName',
  '3d': 'previewModelName',
} as const;

export interface StorageActions {
  /** The dialog element. The root renders it — `useAppDialog` is component-local. */
  dialog: React.ReactNode;
  download: (file: StorageFileInfo) => Promise<void>;
  copyPath: (file: StorageFileInfo) => Promise<void>;
  /** Delete one file, after a confirmation. */
  remove: (file: StorageFileInfo) => Promise<void>;
  /** Delete the bulk selection, after a confirmation. */
  removeSelected: (files: StorageFileInfo[]) => Promise<void>;
  /** Hand a file to the panel that owns its media type. */
  handoff: (file: StorageFileInfo) => void;
  /** Upload files into the current source and folder. */
  upload: (files: File[]) => Promise<void>;
  busy: boolean;
}

/**
 * The panel's one write surface.
 *
 * Called once by the root and handed down, so the card, the row, the ⋯ menu, the
 * bulk toolbar and the detail rail share one path for delete, download and the
 * handoffs — including the error handling, which is the part that drifts when three
 * components each own a copy.
 *
 * It returns the `useAppDialog` element because that hook's state is
 * component-local: the component that awaits `confirm()` must also render the
 * dialog, or the promise it awaits never resolves (a gap the Integrations pass hit).
 */
export function useStorageActions(): StorageActions {
  const navigate = useNavigate();
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const dialog = useAppDialog();
  const sourceId = useStorageStore((state) => state.activeSourceId);
  const deleteFiles = useDeleteStorageFiles(sourceId);
  const uploadFiles = useUploadStorageFiles();
  const currentPath = useStorageStore((state) => state.currentPath);
  const clearSelection = useStorageStore((state) => state.clearSelection);
  const selectPath = useStorageStore((state) => state.selectPath);

  const download = useCallback(
    async (file: StorageFileInfo) => {
      const url = storageFileUrl(file);
      if (!url) {
        pushToast(`${file.name} is not served by the storage mount`);
        return;
      }
      try {
        // A raw `fetch`, not `lib/api`: this pulls the file's *bytes* to build a
        // download blob, so `api()`'s envelope unwrapping is wrong here.
        const response = await fetch(url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const blob = await response.blob();
        // One seam: the browser anchors it, the native shell writes it to the cache and
        // opens the share sheet. A cross-origin anchor download does not work in the WebView.
        await saveBlob(file.name, blob);
      } catch (error) {
        pushToast(error instanceof Error ? `Download failed: ${error.message}` : 'Download failed');
      }
    },
    [pushToast],
  );

  const copyPath = useCallback(
    async (file: StorageFileInfo) => {
      try {
        await navigator.clipboard.writeText(file.path);
        pushToast('Path copied');
      } catch {
        pushToast('Could not copy the path — the clipboard is unavailable');
      }
    },
    [pushToast],
  );

  const remove = useCallback(
    async (file: StorageFileInfo) => {
      const confirmed = await dialog.confirm({
        title: 'Delete file',
        message: `Delete "${file.name}"?\n\nThis removes the file from disk and cannot be undone.`,
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!confirmed) return;
      try {
        await deleteFiles.mutateAsync([file]);
        selectPath(null);
        pushToast(`Deleted ${file.name}`);
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Failed to delete the file');
      }
    },
    [deleteFiles, dialog, pushToast, selectPath],
  );

  const removeSelected = useCallback(
    async (files: StorageFileInfo[]) => {
      if (files.length === 0) return;
      const confirmed = await dialog.confirm({
        title: 'Delete selected items',
        message: `Delete ${files.length} selected item(s)?\n\nThis removes them from disk and cannot be undone.`,
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!confirmed) return;
      try {
        await deleteFiles.mutateAsync(files);
        clearSelection();
        selectPath(null);
        pushToast(`Deleted ${files.length} item(s)`);
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Failed to delete the selection');
      }
    },
    [clearSelection, deleteFiles, dialog, pushToast, selectPath],
  );

  const handoff = useCallback(
    (file: StorageFileInfo) => {
      const target = capabilitiesFor(file).handoff;
      if (!target) return;
      const url = storageFileUrl(file);
      if (!url) {
        pushToast(`${file.name} is not served by the storage mount`);
        return;
      }
      navigate(pathForView(target.view), {
        state: { [HANDOFF_STATE_KEY[target.view]]: url, [HANDOFF_NAME_KEY[target.view]]: file.name },
      });
    },
    [navigate, pushToast],
  );

  const upload = useCallback(
    async (files: File[]) => {
      if (!sourceId || files.length === 0) return;
      try {
        const result = await uploadFiles.mutateAsync({ sourceId, files, subPath: currentPath });
        if (result.failed.length === 0) {
          pushToast(`Uploaded ${result.uploaded.length} file(s)`);
        } else if (result.uploaded.length === 0) {
          pushToast(`Upload failed for ${result.failed.length} file(s)`);
        } else {
          // Both halves reported: a partial upload must not read as a complete one.
          pushToast(`Uploaded ${result.uploaded.length}, failed ${result.failed.length}`);
        }
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Upload failed');
      }
    },
    [currentPath, pushToast, sourceId, uploadFiles],
  );

  return {
    dialog: dialog.dialog,
    download,
    copyPath,
    remove,
    removeSelected,
    handoff,
    upload,
    busy: deleteFiles.isPending || uploadFiles.isPending,
  };
}
