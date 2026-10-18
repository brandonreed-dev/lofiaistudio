import { useRef, useState } from 'react';
import { defined } from '@lofiaistudio/shared';
import { useVideoStore, type GeneratedVideo, type SavedVideoConfig } from '@/stores/videoStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { VideoPanelTab } from './types';
import { useVideoModels } from './hooks/useVideoModels';
import { useVideoGeneration } from './hooks/useVideoGeneration';
import { useVideoActions } from './hooks/useVideoActions';
import { useVideoHotkeys } from './hooks/useVideoHotkeys';
import { VideoHeader } from './parts/VideoHeader';
import { VideoGeneratorTab } from './parts/generator/VideoGeneratorTab';
import { VideoHistoryTab } from './parts/history/VideoHistoryTab';
import { VideoTemplatesTab } from './parts/templates/VideoTemplatesTab';
import { VideoTemplateSaveDialog } from './parts/templates/VideoTemplateSaveDialog';
import { VideoLightbox } from './parts/lightbox/VideoLightbox';

/**
 * Video panel root. Composes the focused hooks (models, generation, actions,
 * hotkeys) and owns only the state that is truly cross-component: the active tab,
 * the parameters-rail flag, the save-template dialog and the prompt-box ref the
 * `/` hotkey focuses. Everything else lives in `useVideoStore` (or the
 * orchestration store) or in the part that renders it.
 *
 * The dialog lives here rather than in the rail, so the rail's button, the
 * Templates tab's "From current settings" button and Ctrl/Cmd+S all open the same
 * one — and Ctrl+S does not have to force the rail open to reach it.
 */
export function VideoPanel() {
  useVideoModels();
  const { generate } = useVideoGeneration();

  const [tab, setTab] = useState<VideoPanelTab>('generator');
  // The mock keeps the rail visible; the header's Parameters button toggles it.
  const [showParams, setShowParams] = useState(true);
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement>(null);

  const isGenerating = useVideoStore((s) => s.isGenerating);
  const loadConfigIntoGenerator = useVideoStore((s) => s.loadConfigIntoGenerator);
  const selectedVideo = useVideoStore((s) => s.selectedVideo);
  const setSelectedVideo = useVideoStore((s) => s.setSelectedVideo);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  /**
   * Load a generated clip's prompt/params into the generator and jump there. The
   * recorded seed comes with the params, so "reuse settings" reproduces the clip
   * rather than rolling a new one.
   */
  const loadVideoConfig = (video: GeneratedVideo) => {
    const config: SavedVideoConfig = {
      id: video.id,
      name: video.prompt,
      prompt: video.prompt,
      ...defined('negativePrompt', video.negativePrompt),
      params: { ...video.params },
      modelId: video.modelId,
      createdAt: video.timestamp.toISOString(),
    };
    loadConfigIntoGenerator(config);
    setTab('generator');
    setShowParams(true);
    setSelectedVideo(null);
    pushToast('Loaded video config into generator');
  };

  const actions = useVideoActions({ onReuseSettings: loadVideoConfig });

  useVideoHotkeys({
    tab,
    isGenerating,
    onGenerate: () => void generate(),
    onSaveTemplate: () => setShowSaveTemplate(true),
    onFocusPrompt: () => promptRef.current?.focus(),
    // Topmost overlay first: the save dialog, the lightbox, then the rail.
    onEscape: () => {
      if (showSaveTemplate) {
        setShowSaveTemplate(false);
        return;
      }
      if (selectedVideo) {
        setSelectedVideo(null);
        return;
      }
      if (tab === 'generator') setShowParams(false);
    },
  });

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <VideoHeader
        tab={tab}
        onTab={setTab}
        showParams={showParams}
        onToggleParams={() => setShowParams((open) => !open)}
      />
      {tab === 'generator' && (
        <VideoGeneratorTab
          showParams={showParams}
          setShowParams={setShowParams}
          actions={actions}
          onGenerate={() => void generate()}
          onSaveTemplate={() => setShowSaveTemplate(true)}
          promptRef={promptRef}
        />
      )}
      {tab === 'history' && <VideoHistoryTab actions={actions} />}
      {tab === 'templates' && (
        <VideoTemplatesTab onLoadConfig={() => setTab('generator')} onSaveTemplate={() => setShowSaveTemplate(true)} />
      )}
      <VideoLightbox video={selectedVideo} actions={actions} onClose={() => setSelectedVideo(null)} />
      <VideoTemplateSaveDialog open={showSaveTemplate} onClose={() => setShowSaveTemplate(false)} />
    </div>
  );
}
