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
  // The mock keeps the rail visible; the header's Parameters button toggles it.
  const [showParams, setShowParams] = useState(true);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const loadConfigIntoGenerator = useImageStore((s) => s.loadConfigIntoGenerator);
  const setParams = useImageStore((s) => s.setParams);
  const addExternalImage = useImageStore((s) => s.addExternalImage);
  const selectedImage = useImageStore((s) => s.selectedImage);
  const setSelectedImage = useImageStore((s) => s.setSelectedImage);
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
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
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
      <ImageLightbox image={selectedImage} actions={actions} onClose={() => setSelectedImage(null)} />
    </div>
  );
}
