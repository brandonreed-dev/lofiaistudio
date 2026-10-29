import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Model } from '@lofiaistudio/shared';
import { useAppDialog } from '@/components/ui/dialog';
import { applyModelStatusEvent, useAllModels } from '@/lib/queries/models';
import { initDownloadEvents, useDeleteLocalModel } from '@/lib/queries/downloads';
import { pathForView } from '@/routes/routePaths';
import type { View } from '@/routes/viewTypes';
import { useModelStore, useOrchestrationStore } from '@/stores';
import { isStudioManagedModel } from './modelPanelHelpers';
import { useModelLoadActions } from './hooks/useModelLoadActions';
import { useModelsHotkeys } from './hooks/useModelsHotkeys';
import { CatalogTab } from './parts/catalog/CatalogTab';
import { ModelDetailsDrawer } from './parts/detail/ModelDetailsDrawer';
import { DownloadsTab } from './parts/downloads/DownloadsTab';
import { InstalledTab } from './parts/installed/InstalledTab';
import { ModelsHeader } from './parts/ModelsHeader';
import type { ModelsPanelTab } from './types';

/** Where "Use in …" sends you, per modality. */
const VIEW_FOR_MODALITY: Record<Model['modality'], View> = {
  text: 'text',
  image: 'image',
  audio: 'audio',
  video: 'video',
  '3d': '3d',
};

/**
 * Models panel root. Owns only what genuinely crosses components: the active tab,
 * the model the details drawer is showing, the search-input ref the `/` hotkey
 * focuses, and the two app-wide actions (select-for-the-app, delete).
 *
 * Everything else lives where it is used: the filter axes and the layout in
 * `modelsStore`, the catalog and download state in the query cache / `modelStore`,
 * the load/unload path in `useModelLoadActions`. See
 * `docs/panel-refactor-pattern.md`.
 */
export function ModelsPanel() {
  const models = useAllModels();
  // `useAllModels` covers all five modalities — the panel used to drop `3d`, so
  // 3D models never appeared here at all.
  const allModels = useMemo(
    () => [...models.text, ...models.image, ...models.audio, ...models.video, ...models['3d']],
    [models],
  );

  const [tab, setTab] = useState<ModelsPanelTab>('installed');
  const [selectedModel, setSelectedModel] = useState<Model | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const loadActions = useModelLoadActions();

  const setAppModel = useModelStore((s) => s.setSelectedModel);
  const selectModelForProvider = useModelStore((s) => s.selectModelForProvider);
  const deleteLocalModel = useDeleteLocalModel();
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const dialog = useAppDialog();
  const navigate = useNavigate();

  useEffect(() => {
    // The list itself comes from `useDownloads`; this only wires the live updates.
    initDownloadEvents({ onModelStatus: applyModelStatusEvent });
  }, []);

  /**
   * Opening a model's details also makes it the active model for the rest of the
   * app (chat's `selectedModel.text`, the generators' pickers). Without that the
   * panel had zero effect on what other panels use.
   */
  const handleOpen = useCallback(
    (model: Model) => {
      setSelectedModel(model);
      setAppModel(model.modality, model.id);
      loadActions.clearError();
    },
    [loadActions, setAppModel],
  );

  /** Point the modality's panel at this model — provider and model set together. */
  const handleUse = useCallback(
    (model: Model) => {
      selectModelForProvider(model.modality, model.runtime, model.id);
      pushToast(`Selected ${model.name} for ${model.modality}`);
      navigate(pathForView(VIEW_FOR_MODALITY[model.modality]));
    },
    [navigate, pushToast, selectModelForProvider],
  );

  /**
   * Deletes a Studio-managed model from disk. There is deliberately no load/unload
   * control in the list — that lives in the drawer, where each runtime's real
   * behaviour can be stated — but a loaded model holds its file handle open, so
   * deleting is only offered once it is unloaded.
   */
  const handleDelete = useCallback(
    async (model: Model) => {
      if (!isStudioManagedModel(model)) return;
      // Belt and braces beside the drawer's disabled button: the server refuses a bundled file with a
      // 409, and asking first is cheaper than a round trip that can only fail.
      if (model.bundled) {
        pushToast(`${model.name} ships with the Studio (defaults/models) and cannot be deleted here.`);
        return;
      }
      const confirmed = await dialog.confirm({
        title: 'Delete model',
        message: `Delete "${model.name}" from local storage?\n\nThis removes the weights from ~/.lofiaistudio/models/${model.modality}/ and cannot be undone.`,
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!confirmed) return;
      try {
        await deleteLocalModel.mutateAsync({ modality: model.modality, fileName: model.id });
        // Clear the app-wide selection so the refetch auto-selects a model that
        // still exists instead of chat pointing at deleted weights.
        setAppModel(model.modality, null);
        setSelectedModel(null);
        pushToast(`Deleted ${model.name}`);
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Failed to delete model');
      }
    },
    [deleteLocalModel, dialog, pushToast, setAppModel],
  );

  useModelsHotkeys({
    onFocusSearch: () => searchRef.current?.focus(),
    onEscape: () => setSelectedModel(null),
  });

  return (
    <div className="relative mx-auto px-7 pb-12 pt-6">
      <ModelsHeader tab={tab} onTab={setTab} allModels={allModels} />

      {tab === 'installed' && (
        <InstalledTab allModels={allModels} selectedModel={selectedModel} onOpen={handleOpen} searchRef={searchRef} />
      )}
      {tab === 'catalog' && <CatalogTab />}
      {tab === 'downloads' && <DownloadsTab />}

      <ModelDetailsDrawer
        model={selectedModel}
        loadActions={loadActions}
        deleting={deleteLocalModel.isPending}
        onClose={() => setSelectedModel(null)}
        onUse={handleUse}
        onDelete={(model) => void handleDelete(model)}
      />

      {dialog.dialog}
    </div>
  );
}
