import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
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
  const addExternalModel = useModel3DStore((s) => s.addExternalModel);
  const setViewMode = useModel3DStore((s) => s.setViewMode);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const location = useLocation();
  const navigate = useNavigate();

  // The Storage panel deep-links 3D files here via router state. Register the
  // file as a history entry, focus it, then clear the state so a reload or a
  // back-navigation doesn't re-trigger the import.
  const handledPreviewRef = useRef<string | null>(null);
  useEffect(() => {
    const state = location.state as { previewModelUrl?: string; previewModelName?: string } | null;
    const url = state?.previewModelUrl;
    if (!url || handledPreviewRef.current === url) return;
    handledPreviewRef.current = url;
    const name = state?.previewModelName ?? url.split('/').pop() ?? 'model.glb';
    addExternalModel(url, decodeURIComponent(name));
    setTab('history');
    setViewMode('single');
    pushToast('Opened model from Storage');
    navigate(location.pathname, { replace: true, state: null });
  }, [location, addExternalModel, setViewMode, pushToast, navigate]);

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
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <div className="mb-[22px] flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">3D Models</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            Generate 3D models with local runtimes. Browse history, save configs, and download models.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {tab === 'generator' && (
            <>
              {models.length > 0 && (
                <button
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
                  onClick={() => setShowSaveConfig(!showSaveConfig)}
                >
                  <Save size={14} />
                  Save Config
                </button>
              )}
              <button
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
                onClick={() => setShowParams(!showParams)}
              >
                <Settings size={14} />
                Parameters
              </button>
            </>
          )}
        </div>
      </div>

      <div className="mb-5 flex gap-0.5 border-b border-[var(--border-c)]">
        <SubTab active={tab === 'generator'} onClick={() => setTab('generator')}>
          Generator
        </SubTab>
        <SubTab active={tab === 'history'} onClick={() => setTab('history')}>
          History{' '}
          <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {models.length}
          </span>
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
