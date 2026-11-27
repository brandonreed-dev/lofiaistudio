import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useImageStore, type GeneratedImage, type SavedImageConfig } from '@/stores/imageStore';
import type { ImagePanelTab } from './types';
import { useImageModels } from './hooks/useImageModels';
import { useImageGeneration } from './hooks/useImageGeneration';
import { useImageActions } from './hooks/useImageActions';
import { useImageHotkeys } from './hooks/useImageHotkeys';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { ImageHeader } from './parts/ImageHeader';
import { ImageGeneratorTab } from './parts/generator/ImageGeneratorTab';
import { ImageHistoryTab } from './parts/history/ImageHistoryTab';
import { ImageTemplatesTab } from './parts/templates/ImageTemplatesTab';
import { ImageLightbox } from './parts/lightbox/ImageLightbox';
import { PromptLibraryTab } from '../shared/library/PromptLibraryTab';
import { TagsTab } from '../shared/library/TagsTab';

/**
 * Image panel root. Composes the focused hooks (models, generation, actions,
 * hotkeys) and owns only the state that is truly cross-component: the active
 * tab, the parameters-rail flag and the prompt-box ref the `/` hotkey focuses.
 * Everything else lives in `useImageStore` (or the orchestration store) or in
 * the part that renders it.
 */
export function ImagePanel() {
  useImageModels();
  const { generate } = useImageGeneration();

  const [tab, setTab] = useState<ImagePanelTab>('generator');
  const [showParams, setShowParams] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const loadConfigIntoGenerator = useImageStore((s) => s.loadConfigIntoGenerator);
  const setParams = useImageStore((s) => s.setParams);
  const addExternalImage = useImageStore((s) => s.addExternalImage);
  const selectedImage = useImageStore((s) => s.selectedImage);
  const setSelectedImage = useImageStore((s) => s.setSelectedImage);
  const images = useImageStore((s) => s.images);
  const promptTemplates = useImageStore((s) => s.promptTemplates);
  const addPromptTemplate = useImageStore((s) => s.addPromptTemplate);
  const deletePromptTemplate = useImageStore((s) => s.deletePromptTemplate);
  const setPrompt = useImageStore((s) => s.setPrompt);
  const setNegativePrompt = useImageStore((s) => s.setNegativePrompt);
  const getTags = useImageStore((s) => s.getTags);
  const removeTag = useImageStore((s) => s.removeTag);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const location = useLocation();
  const navigate = useNavigate();

  // The Storage panel deep-links images here via router state. Register the
  // file as a history entry, open it in the lightbox, then clear the state so a
  // reload or a back-navigation doesn't re-trigger the import.
  const handledPreviewRef = useRef<string | null>(null);
  useEffect(() => {
    const state = location.state as { previewImageUrl?: string; previewImageName?: string } | null;
    const url = state?.previewImageUrl;
    if (!url || handledPreviewRef.current === url) return;
    handledPreviewRef.current = url;
    const name = state?.previewImageName ?? url.split('/').pop() ?? 'image.png';
    addExternalImage(url, decodeURIComponent(name));
    setTab('history');
    pushToast('Opened image from Storage');
    navigate(location.pathname, { replace: true, state: null });
  }, [location, addExternalImage, pushToast, navigate]);

  /**
   * Load a generated image's prompt/params into the generator and jump there.
   * The seed is locked to the one that produced the image, so "reuse settings"
   * reproduces it rather than rolling a new one.
   */
  const loadImageConfig = (image: GeneratedImage) => {
    const config: SavedImageConfig = {
      id: image.id,
      name: image.prompt,
      prompt: image.prompt,
      negativePrompt: image.negativePrompt ?? '',
      params: { ...image.params },
      createdAt: image.timestamp.toISOString(),
    };
    loadConfigIntoGenerator(config);
    if (image.seed !== undefined) setParams({ seed: image.seed });
    setTab('generator');
    setShowParams(true);
    setSelectedImage(null);
    pushToast('Loaded image config into generator (seed locked)');
  };

  const actions = useImageActions({ onReuseSettings: loadImageConfig });

  useImageHotkeys({
    onGenerate: () => void generate(),
    onFocusPrompt: () => promptRef.current?.focus(),
    // Topmost overlay first: the lightbox, then the parameters rail.
    onEscape: () => {
      if (selectedImage) {
        setSelectedImage(null);
        return;
      }
      if (tab === 'generator') setShowParams(false);
    },
  });

  return (
    <div className="mx-auto px-7 pb-12 pt-6">
      <ImageHeader
        tab={tab}
        onTab={setTab}
        showParams={showParams}
        onToggleParams={() => setShowParams((open) => !open)}
      />
      {tab === 'generator' && (
        <ImageGeneratorTab
          showParams={showParams}
          setShowParams={setShowParams}
          actions={actions}
          onGenerate={() => void generate()}
          promptRef={promptRef}
        />
      )}
      {tab === 'history' && <ImageHistoryTab actions={actions} />}
      {tab === 'templates' && <ImageTemplatesTab onLoadConfig={() => setTab('generator')} />}
      {tab === 'prompts' && (
        <PromptLibraryTab
          prompts={promptTemplates.map((template) => ({
            id: template.id,
            name: template.name,
            prompt: template.prompt,
            ...(template.negativePrompt ? { negativePrompt: template.negativePrompt } : {}),
            createdAt: template.createdAt,
          }))}
          description="Reusable image prompts. Use writes the prompt and negative prompt into the generator."
          emptyHint="Save a prompt here, or use the one you have dialled in from the generator."
          withNegative
          onUse={(entry) => {
            setPrompt(entry.prompt);
            setNegativePrompt(entry.negativePrompt ?? '');
            setTab('generator');
          }}
          onDelete={deletePromptTemplate}
          onAdd={(draft) => addPromptTemplate(draft)}
        />
      )}
      {tab === 'tags' && (
        <TagsTab
          entries={images.map((image) => ({
            id: image.id,
            label: image.prompt,
            tags: getTags(image.id),
            meta: image.modelId,
          }))}
          description="Tags assigned to generated images. Search, sort by usage, and open the result."
          emptyHint="Add a tag from an image's details, then it appears here."
          onOpen={(id) => {
            const image = images.find((candidate) => candidate.id === id);
            if (image) setSelectedImage(image);
          }}
          onRemoveTag={removeTag}
        />
      )}
      <ImageLightbox image={selectedImage} actions={actions} onClose={() => setSelectedImage(null)} />
    </div>
  );
}
