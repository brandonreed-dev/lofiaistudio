import { useState } from 'react';
import { Save, Settings } from 'lucide-react';
import { SubTab } from '@/components/ui/field';
import { useModel3DStore, type GeneratedModel3D } from '@/stores/model3dStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { Model3DPanelTab } from './types';
import { useModel3DCatalog } from './hooks/useModel3DCatalog';
import { useModel3DGeneration } from './hooks/useModel3DGeneration';
import { Model3DGeneratorTab } from './parts/generator/Model3DGeneratorTab';
import { Model3DHistoryTab } from './parts/history/Model3DHistoryTab';

/**
 * 3D panel root. Composes the focused hooks (catalog, generation) and owns
 * only the state that is truly cross-component: the active tab and the two
 * generator flags the header buttons share. Everything else lives in
 * `useModel3DStore` (or the model/orchestration stores) or in the part that
 * renders it.
 */
export function Model3DPanel() {
  useModel3DCatalog();
  const { generate } = useModel3DGeneration();

  const [tab, setTab] = useState<Model3DPanelTab>('generator');
  const [showParams, setShowParams] = useState(false);
  const [showSaveConfig, setShowSaveConfig] = useState(false);

  const models = useModel3DStore((s) => s.models);
  const loadConfigIntoGenerator = useModel3DStore((s) => s.loadConfigIntoGenerator);
  const setViewMode = useModel3DStore((s) => s.setViewMode);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  /** Load a generated model's prompt/params into the generator and jump there. */
  const loadModelConfig = (model: GeneratedModel3D) => {
    loadConfigIntoGenerator({
      id: model.id,
      name: model.prompt,
      prompt: model.prompt,
      negativePrompt: model.negativePrompt ?? '',
      mode: 'text-to-3d',
      params: { ...model.params },
      createdAt: model.timestamp.toISOString(),
    });
    setTab('generator');
    setShowParams(true);
    setViewMode('grid');
    pushToast('Loaded model config into generator');
  };

  return (
    <div className="orch-view">
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">3D Models</h1>
          <p className="orch-view-subtitle">
            Generate 3D models with local runtimes. Browse history, save configs, and download models.
          </p>
        </div>
        <div className="orch-view-actions">
          {tab === 'generator' && (
            <>
              {models.length > 0 && (
                <button className="orch-btn" onClick={() => setShowSaveConfig(!showSaveConfig)}>
                  <Save size={14} />Save Config
                </button>
              )}
              <button className="orch-btn" onClick={() => setShowParams(!showParams)}>
                <Settings size={14} />Parameters
              </button>
            </>
          )}
        </div>
      </div>

      <div className="orch-subtabs">
        <SubTab active={tab === 'generator'} onClick={() => setTab('generator')}>Generator</SubTab>
        <SubTab active={tab === 'history'} onClick={() => setTab('history')}>
          History <span className="count">{models.length}</span>
        </SubTab>
      </div>

      {tab === 'generator' ? (
        <Model3DGeneratorTab
          showParams={showParams}
          setShowParams={setShowParams}
          showSaveConfig={showSaveConfig}
          setShowSaveConfig={setShowSaveConfig}
          onLoadModelConfig={loadModelConfig}
          onGenerate={() => void generate()}
        />
      ) : (
        <Model3DHistoryTab onLoadModelConfig={loadModelConfig} />
      )}
    </div>
  );
}