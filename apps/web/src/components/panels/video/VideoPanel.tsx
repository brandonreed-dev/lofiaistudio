import { useState } from 'react';
import { SubTab } from '@/components/ui/field';
import { useVideoStore } from '@/stores/videoStore';
import type { VideoPanelTab } from './types';
import { useVideoModels } from './hooks/useVideoModels';
import { useVideoGeneration } from './hooks/useVideoGeneration';
import { VideoGeneratorTab } from './parts/generator/VideoGeneratorTab';
import { VideoHistoryTab } from './parts/history/VideoHistoryTab';

/**
 * Video panel root. Composes the focused hooks (models, generation) and owns
 * only the state that is truly cross-component: the active tab and the two
 * generator flags the header buttons share. Everything else lives in
 * `useVideoStore` or in the part that renders it.
 */
export function VideoPanel() {
  useVideoModels();
  const { generate } = useVideoGeneration();

  const [tab, setTab] = useState<VideoPanelTab>('generator');
  const [showParams, setShowParams] = useState(false);
  const [showSaveConfig, setShowSaveConfig] = useState(false);

  const videos = useVideoStore((s) => s.videos);
  const history = useVideoStore((s) => s.history);
  const savedConfigs = useVideoStore((s) => s.savedConfigs);

  return (
    <div className="orch-view">
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">Video</h1>
          <p className="orch-view-subtitle">Generate videos with local models. Browse history, save configs, and manage prompt templates.</p>
        </div>
        <div className="orch-view-actions">
          {tab === 'generator' && (
            <>
              {videos.length > 0 && <button className="orch-btn" onClick={() => setShowSaveConfig(true)}>Save Config</button>}
              <button className="orch-btn" onClick={() => setShowParams(!showParams)}>Parameters</button>
            </>
          )}
        </div>
      </div>
      <div className="orch-subtabs">
        <SubTab active={tab === 'generator'} onClick={() => setTab('generator')}>Generator</SubTab>
        <SubTab active={tab === 'history'} onClick={() => setTab('history')}>History <span className="count">{history.length}</span></SubTab>
        <SubTab active={tab === 'workflows'} onClick={() => setTab('workflows')}>Workflows <span className="count">{savedConfigs.length}</span></SubTab>
      </div>
      {tab === 'generator' && (
        <VideoGeneratorTab
          showParams={showParams}
          setShowParams={setShowParams}
          showSaveConfig={showSaveConfig}
          setShowSaveConfig={setShowSaveConfig}
          onGenerate={() => void generate()}
        />
      )}
      {tab === 'history' && <VideoHistoryTab />}
      {tab === 'workflows' && (
        <div className="orch-card" style={{ padding: 48, textAlign: 'center', color: 'var(--text-2)' }}>
          <p>Workflow integrations coming soon.</p>
        </div>
      )}
    </div>
  );
}
