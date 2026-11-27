import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useModel3DStore, type GeneratedModel3D } from '@/stores/model3dStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { Model3DPanelTab } from './types';
import { useModel3DModels } from './hooks/useModel3DModels';
import { useModel3DGeneration } from './hooks/useModel3DGeneration';
import { useModel3DActions } from './hooks/useModel3DActions';
import { useModel3DHotkeys } from './hooks/useModel3DHotkeys';
import { Model3DHeader } from './parts/Model3DHeader';
import { Model3DGeneratorTab } from './parts/generator/Model3DGeneratorTab';
import { Model3DHistoryTab } from './parts/history/Model3DHistoryTab';
import { Model3DTemplatesTab } from './parts/templates/Model3DTemplatesTab';
import { Model3DTemplateSaveDialog } from './parts/templates/Model3DTemplateSaveDialog';
import { applyModel3DTemplate } from './parts/templates/applyModel3DTemplate';
import { PromptLibraryTab } from '../shared/library/PromptLibraryTab';
import { TagsTab } from '../shared/library/TagsTab';

/**
 * 3D panel root. Composes the focused hooks (models, generation, actions,
 * hotkeys) and owns only the state that is truly cross-component: the active tab,
 * the parameters-rail flag, the save-template dialog and the prompt-box ref the
 * `/` hotkey focuses. Everything else lives in `useModel3DStore` (or the
 * orchestration store) or in the part that renders it.
 *
 * The dialog lives here rather than in the rail, so the rail's button, the
 * Templates tab's "From current settings" button and Ctrl/Cmd+S all open the same
 * one — and Ctrl+S does not have to force the rail open to reach it.
 */
export function Model3DPanel() {
  useModel3DModels();
  const { generate } = useModel3DGeneration();

  const [tab, setTab] = useState<Model3DPanelTab>('generator');
  const [showParams, setShowParams] = useState(false);
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const isGenerating = useModel3DStore((s) => s.isGenerating);
  const setSelectedModel = useModel3DStore((s) => s.setSelectedModel);
  const addExternalModel = useModel3DStore((s) => s.addExternalModel);
  const models = useModel3DStore((s) => s.models);
  const promptTemplates = useModel3DStore((s) => s.promptTemplates);
  const addTemplate = useModel3DStore((s) => s.addTemplate);
  const deletePromptTemplate = useModel3DStore((s) => s.deletePromptTemplate);
  const setPrompt = useModel3DStore((s) => s.setPrompt);
  const setNegativePrompt = useModel3DStore((s) => s.setNegativePrompt);
  const getTags = useModel3DStore((s) => s.getTags);
  const removeTag = useModel3DStore((s) => s.removeTag);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const location = useLocation();
  const navigate = useNavigate();

  // The Storage panel deep-links 3D files here via router state. Register the
  // file as a history entry (which also selects it), show it in the viewport,
  // then clear the state so a reload or a back-navigation doesn't re-trigger it.
  const handledPreviewRef = useRef<string | null>(null);
  useEffect(() => {
    const state = location.state as { previewModelUrl?: string; previewModelName?: string } | null;
    const url = state?.previewModelUrl;
    if (!url || handledPreviewRef.current === url) return;
    handledPreviewRef.current = url;
    const name = state?.previewModelName ?? url.split('/').pop() ?? 'model.glb';
    addExternalModel(url, decodeURIComponent(name));
    setTab('generator');
    pushToast('Opened model from Storage');
    navigate(location.pathname, { replace: true, state: null });
  }, [location, addExternalModel, pushToast, navigate]);

  /** Clicking a tile points the viewport at that model — there is no lightbox. */
  const openInViewport = (model: GeneratedModel3D) => {
    setSelectedModel(model);
    setTab('generator');
  };

  /**
   * Load a generated model's settings back into the generator. The template
   * helper is the same one the Templates tab uses, so a reused model restores its
   * prompt, params and checkpoint identically — and the recorded seed comes with
   * the params, so the run is reproducible.
   */
  const loadModelConfig = (model: GeneratedModel3D) => {
    applyModel3DTemplate({
      id: model.id,
      name: model.prompt,
      prompt: model.prompt,
      negativePrompt: model.negativePrompt ?? '',
      params: { ...model.params },
      modelId: model.modelId,
      createdAt: model.timestamp.toISOString(),
      ...(model.usedReference ? { mode: 'image-to-3d' as const } : {}),
    });
    setTab('generator');
    setShowParams(true);
    setSelectedModel(null);
    pushToast('Loaded model settings into generator');
  };

  const actions = useModel3DActions({ onReuseSettings: loadModelConfig, onOpenInViewport: openInViewport });

  useModel3DHotkeys({
    tab,
    isGenerating,
    onGenerate: () => void generate(),
    onSaveTemplate: () => setShowSaveTemplate(true),
    onFocusPrompt: () => promptRef.current?.focus(),
    // Topmost overlay first: the save dialog, then the parameters rail.
    onEscape: () => {
      if (showSaveTemplate) {
        setShowSaveTemplate(false);
        return;
      }
      if (tab === 'generator') setShowParams(false);
    },
  });

  return (
    <div className="mx-auto px-7 pb-12 pt-6">
      <Model3DHeader
        tab={tab}
        onTab={setTab}
        showParams={showParams}
        onToggleParams={() => setShowParams((open) => !open)}
      />
      {tab === 'generator' && (
        <Model3DGeneratorTab
          showParams={showParams}
          setShowParams={setShowParams}
          actions={actions}
          onGenerate={() => void generate()}
          onSaveTemplate={() => setShowSaveTemplate(true)}
          promptRef={promptRef}
        />
      )}
      {tab === 'history' && <Model3DHistoryTab actions={actions} />}
      {tab === 'templates' && (
        <Model3DTemplatesTab
          onLoadConfig={() => setTab('generator')}
          onSaveTemplate={() => setShowSaveTemplate(true)}
        />
      )}
      {tab === 'prompts' && (
        <PromptLibraryTab
          prompts={promptTemplates.map((template) => ({
            id: template.id,
            name: template.name,
            prompt: template.prompt,
            ...(template.negativePrompt ? { negativePrompt: template.negativePrompt } : {}),
            createdAt: template.createdAt,
          }))}
          description="Reusable 3D prompts. Use writes the prompt and negative prompt into the generator."
          emptyHint="Save a prompt here, then reuse it for another object."
          withNegative
          onUse={(entry) => {
            setPrompt(entry.prompt);
            setNegativePrompt(entry.negativePrompt ?? '');
            setTab('generator');
          }}
          onDelete={deletePromptTemplate}
          onAdd={(draft) =>
            addTemplate({
              name: draft.name,
              prompt: draft.prompt,
              ...(draft.negativePrompt ? { negativePrompt: draft.negativePrompt } : {}),
            })
          }
        />
      )}
      {tab === 'tags' && (
        <TagsTab
          entries={models.map((model) => ({
            id: model.id,
            label: model.prompt,
            tags: getTags(model.id),
            meta: model.modelId,
          }))}
          description="Tags assigned to generated 3D models. Search, sort by usage, and open the result."
          emptyHint="Add a tag from a model's details, then it appears here."
          onOpen={(id) => {
            const model = models.find((candidate) => candidate.id === id);
            if (model) {
              setSelectedModel(model);
              setTab('generator');
            }
          }}
          onRemoveTag={removeTag}
        />
      )}
      <Model3DTemplateSaveDialog open={showSaveTemplate} onClose={() => setShowSaveTemplate(false)} />
    </div>
  );
}
