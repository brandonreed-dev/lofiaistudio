import { useState } from 'react';
import { SubTab } from '@/components/ui/field';
import { useImageStore } from '@/stores/imageStore';
import type { ImagePanelTab } from './types';
import { useImageModels } from './hooks/useImageModels';
import { useImageGeneration } from './hooks/useImageGeneration';
import { useImageWorkflows } from './hooks/useImageWorkflows';
import { ImageGeneratorTab } from './parts/generator/ImageGeneratorTab';
import { ImageHistoryTab } from './parts/history/ImageHistoryTab';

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
  const [showSaveConfig, setShowSaveConfig] = useState(false);

  const images = useImageStore((s) => s.images);
  const savedConfigs = useImageStore((s) => s.savedConfigs);
  const imageWorkflows = useImageWorkflows();

  return (
    <div className="orch-view">
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">Image</h1>
          <p className="orch-view-subtitle">Generate images with local models. Browse history, save configs, and edit image generation workflows.</p>
        </div>
        <div className="orch-view-actions">
          {tab === 'generator' && (
            <>
              {images.length > 0 && <button className="orch-btn" onClick={() => setShowSaveConfig(true)}>Save Config</button>}
              <button className="orch-btn" onClick={() => setShowParams(!showParams)}>Parameters</button>
            </>
          )}
        </div>
      </div>
      <div className="orch-subtabs">
        <SubTab active={tab === 'generator'} onClick={() => setTab('generator')}>Generator</SubTab>
        <SubTab active={tab === 'history'} onClick={() => setTab('history')}>History <span className="count">{images.length}</span></SubTab>
        <SubTab active={tab === 'workflows'} onClick={() => setTab('workflows')}>Workflows <span className="count">{imageWorkflows.length + savedConfigs.length}</span></SubTab>
      </div>
      {tab === 'generator' && (
        <ImageGeneratorTab
          showParams={showParams}
          setShowParams={setShowParams}
          showSaveConfig={showSaveConfig}
          setShowSaveConfig={setShowSaveConfig}
          onGenerate={() => void generate()}
        />
      )}
      {tab === 'history' && <ImageHistoryTab />}
      {tab === 'workflows' && (
        <div className="orch-card" style={{ padding: 48, textAlign: 'center', color: 'var(--text-2)' }}>
          <p>Workflow editor coming soon.</p>
        </div>
      )}
    </div>
  );
}
