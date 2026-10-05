import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Settings } from 'lucide-react';
import { SubTab } from '@/components/ui/field';
import { useImageStore, type GeneratedImage, type SavedImageConfig } from '@/stores/imageStore';
import type { ImagePanelTab } from './types';
import { useImageModels } from './hooks/useImageModels';
import { useImageGeneration } from './hooks/useImageGeneration';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { ImageGeneratorTab } from './parts/generator/ImageGeneratorTab';
import { ImageHistoryTab } from './parts/history/ImageHistoryTab';
import { ImageTemplatesTab } from './parts/templates/ImageTemplatesTab';

/**
 * Image panel root. Composes the focused hooks (models, generation) and owns
 * only the state that is truly cross-component: the active tab and the two
 * generator flags the header buttons share. Everything else lives in
 * `useImageStore` (or the orchestration store) or in the part that renders it.
 */
export function ImagePanel() {
  useImageModels();
  const { generate } = useImageGeneration();

  const [tab, setTab] = useState<ImagePanelTab>('generator');
  const [showParams, setShowParams] = useState(false);

  const images = useImageStore((s) => s.images);
  const templateCount = useImageStore((s) => s.savedConfigs.length);
  const loadConfigIntoGenerator = useImageStore((s) => s.loadConfigIntoGenerator);
  const addExternalImage = useImageStore((s) => s.addExternalImage);
  const setViewMode = useImageStore((s) => s.setViewMode);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const location = useLocation();
  const navigate = useNavigate();

  // The Storage panel deep-links images here via router state. Register the
  // file as a history entry, focus it, then clear the state so a reload or a
  // back-navigation doesn't re-trigger the import.
  const handledPreviewRef = useRef<string | null>(null);
  useEffect(() => {
    const state = location.state as { previewImageUrl?: string; previewImageName?: string } | null;
    const url = state?.previewImageUrl;
    if (!url || handledPreviewRef.current === url) return;
    handledPreviewRef.current = url;
    const name = state?.previewImageName ?? url.split('/').pop() ?? 'image.png';
    addExternalImage(url, decodeURIComponent(name));
    setTab('history');
    setViewMode('single');
    pushToast('Opened image from Storage');
    navigate(location.pathname, { replace: true, state: null });
  }, [location, addExternalImage, setViewMode, pushToast, navigate]);

  /** Load a generated image's prompt/params into the generator and jump there. */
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
    setTab('generator');
    setShowParams(true);
    setViewMode('grid');
    pushToast('Loaded image config into generator');
  };

  return (
    <div className="orch-view">
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">Image</h1>
          <p className="orch-view-subtitle">Generate images with local runtimes. Browse history, save configs, and download images.</p>
        </div>
        <div className="orch-view-actions">
          {tab === 'generator' && (
            <>
              <button className="orch-btn" onClick={() => setShowParams(!showParams)}>
                <Settings size={14} />Parameters
              </button>
            </>
          )}
        </div>
      </div>
      <div className="orch-subtabs">
        <SubTab active={tab === 'generator'} onClick={() => setTab('generator')}>Generator</SubTab>
        <SubTab active={tab === 'history'} onClick={() => setTab('history')}>History <span className="count">{images.length}</span></SubTab>
        <SubTab active={tab === 'templates'} onClick={() => setTab('templates')}>Templates <span className="count">{templateCount}</span></SubTab>
      </div>
      {tab === 'generator' && (
        <ImageGeneratorTab
          showParams={showParams}
          setShowParams={setShowParams}
          onLoadImageConfig={loadImageConfig}
          onGenerate={() => void generate()}
        />
      )}
      {tab === 'history' && (
        <ImageHistoryTab onLoadImageConfig={loadImageConfig} />
      )}
      {tab === 'templates' && (
        <ImageTemplatesTab onLoadConfig={() => setTab('generator')} />
      )}
    </div>
  );
}
