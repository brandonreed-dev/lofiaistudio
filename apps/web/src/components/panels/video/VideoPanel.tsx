import { useState } from 'react';
import { SubTab } from '@/components/ui/field';
import { useVideoStore, type GeneratedVideo } from '@/stores/videoStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { VideoPanelTab } from './types';
import { useVideoModels } from './hooks/useVideoModels';
import { useVideoGeneration } from './hooks/useVideoGeneration';
import { VideoGeneratorTab } from './parts/generator/VideoGeneratorTab';
import { VideoHistoryTab } from './parts/history/VideoHistoryTab';
import { VideoTemplatesTab } from './parts/templates/VideoTemplatesTab';

/**
 * Video panel root. Composes the focused hooks (models, generation) and owns
 * only the state that is truly cross-component: the active tab and the
 * parameters flag the header button shares. Everything else lives in
 * `useVideoStore` or in the part that renders it.
 */
export function VideoPanel() {
  useVideoModels();
  const { generate } = useVideoGeneration();

  const [tab, setTab] = useState<VideoPanelTab>('generator');
  const [showParams, setShowParams] = useState(false);

  const history = useVideoStore((s) => s.history);
  const savedConfigs = useVideoStore((s) => s.savedConfigs);
  const loadConfigIntoGenerator = useVideoStore((s) => s.loadConfigIntoGenerator);
  const setViewMode = useVideoStore((s) => s.setViewMode);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  /** Load a generated video's prompt/params into the generator and jump there. */
  const loadVideoConfig = (video: GeneratedVideo) => {
    loadConfigIntoGenerator({
      id: video.id,
      name: video.prompt,
      prompt: video.prompt,
      negativePrompt: video.negativePrompt,
      params: { ...video.params },
      modelId: video.modelId,
      createdAt: video.timestamp.toISOString(),
    });
    setTab('generator');
    setShowParams(true);
    setViewMode('grid');
    pushToast('Loaded video config into generator');
  };

  return (
    <div className="orch-view">
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">Video</h1>
          <p className="orch-view-subtitle">Generate videos with local models. Browse history, save templates, and reuse setups.</p>
        </div>
        <div className="orch-view-actions">
          {tab === 'generator' && (
            <button className="orch-btn" onClick={() => setShowParams(!showParams)}>Parameters</button>
          )}
        </div>
      </div>
      <div className="orch-subtabs">
        <SubTab active={tab === 'generator'} onClick={() => setTab('generator')}>Generator</SubTab>
        <SubTab active={tab === 'history'} onClick={() => setTab('history')}>History <span className="count">{history.length}</span></SubTab>
        <SubTab active={tab === 'templates'} onClick={() => setTab('templates')}>Templates <span className="count">{savedConfigs.length}</span></SubTab>
      </div>
      {tab === 'generator' && (
        <VideoGeneratorTab
          showParams={showParams}
          setShowParams={setShowParams}
          onLoadVideoConfig={loadVideoConfig}
          onGenerate={() => void generate()}
        />
      )}
      {tab === 'history' && <VideoHistoryTab onLoadVideoConfig={loadVideoConfig} />}
      {tab === 'templates' && <VideoTemplatesTab onLoadConfig={() => setTab('generator')} />}
    </div>
  );
}
