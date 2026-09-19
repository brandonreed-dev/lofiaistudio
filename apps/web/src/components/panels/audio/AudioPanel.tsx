import { useCallback, useState } from 'react';
import { SubTab } from '@/components/ui/field';
import { useAudioStore } from '@/stores/audioStore';
import type { AudioPanelTab } from './types';
import { useAudioModels } from './hooks/useAudioModels';
import { useAudioGeneration } from './hooks/useAudioGeneration';
import { useAudioHotkeys } from './hooks/useAudioHotkeys';
import { AudioGeneratorTab } from './parts/generator/AudioGeneratorTab';
import { AudioHistoryTab } from './parts/history/AudioHistoryTab';

/**
 * Audio panel root. Composes the focused hooks (models, generation, hotkeys)
 * and owns only the state that is truly cross-component: the active tab and
 * the two generator flags the header buttons + hotkeys share. Everything else
 * lives in `useAudioStore` or in the part that renders it.
 */
export function AudioPanel() {
  useAudioModels();
  const { transcribe, synthesize } = useAudioGeneration();

  const [tab, setTab] = useState<AudioPanelTab>('generator');
  const [showParams, setShowParams] = useState(false);
  const [showSaveConfig, setShowSaveConfig] = useState(false);

  const mode = useAudioStore((s) => s.mode);
  const isProcessing = useAudioStore((s) => s.isProcessing);
  const selectedResult = useAudioStore((s) => s.selectedResult);
  const setSelectedResult = useAudioStore((s) => s.setSelectedResult);
  const history = useAudioStore((s) => s.history);
  const savedConfigs = useAudioStore((s) => s.savedConfigs);
  const transcriptions = useAudioStore((s) => s.transcriptions);
  const syntheses = useAudioStore((s) => s.syntheses);

  const handleRun = useCallback(() => {
    if (mode === 'stt') void transcribe();
    else void synthesize();
  }, [mode, transcribe, synthesize]);

  const handleOpenSaveConfig = useCallback(() => setShowSaveConfig(true), []);

  const handleEscape = useCallback(() => {
    if (selectedResult) setSelectedResult(null);
    else if (showSaveConfig) setShowSaveConfig(false);
  }, [selectedResult, showSaveConfig, setSelectedResult]);

  useAudioHotkeys({
    tab,
    mode,
    isProcessing,
    hasResults: transcriptions.length > 0 || syntheses.length > 0,
    onRun: handleRun,
    onSaveConfig: handleOpenSaveConfig,
    onEscape: handleEscape,
    setTab,
  });

  const hasSessionResults = transcriptions.length > 0 || syntheses.length > 0;

  return (
    <div className="orch-view">
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">Audio</h1>
          <p className="orch-view-subtitle">Speech-to-text transcription and text-to-speech synthesis with built-in local models.</p>
        </div>
        <div className="orch-view-actions">
          {tab === 'generator' && (
            <>
              {hasSessionResults && <button className="orch-btn" onClick={handleOpenSaveConfig}>Save Config</button>}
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
        <AudioGeneratorTab
          showParams={showParams}
          setShowParams={setShowParams}
          showSaveConfig={showSaveConfig}
          setShowSaveConfig={setShowSaveConfig}
          onTranscribe={() => void transcribe()}
          onSynthesize={() => void synthesize()}
        />
      )}
      {tab === 'history' && <AudioHistoryTab />}
      {tab === 'workflows' && (
        <div className="orch-card" style={{ padding: 48, textAlign: 'center', color: 'var(--text-2)' }}>
          <p>Workflow integrations coming soon.</p>
        </div>
      )}
    </div>
  );
}
