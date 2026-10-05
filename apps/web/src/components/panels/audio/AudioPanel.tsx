import { useCallback, useState } from 'react';
import { SubTab } from '@/components/ui/field';
import { useAudioStore } from '@/stores/audioStore';
import type { AudioPanelTab } from './types';
import { useAudioModels } from './hooks/useAudioModels';
import { useAudioGeneration } from './hooks/useAudioGeneration';
import { useAudioHotkeys } from './hooks/useAudioHotkeys';
import { AudioGeneratorTab } from './parts/generator/AudioGeneratorTab';
import { AudioHistoryTab } from './parts/history/AudioHistoryTab';
import { AudioTemplatesTab } from './parts/templates/AudioTemplatesTab';

/**
 * Audio panel root. Composes the focused hooks (models, generation, hotkeys)
 * and owns only the state that is truly cross-component: the active tab and the
 * two generator flags the header button + hotkeys share. Everything else lives
 * in `useAudioStore` or in the part that renders it.
 */
export function AudioPanel() {
  useAudioModels();
  const { transcribe, synthesize } = useAudioGeneration();

  const [tab, setTab] = useState<AudioPanelTab>('generator');
  const [showParams, setShowParams] = useState(false);
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);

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

  // The Save Template dialog lives in the Parameters panel; the Ctrl/Cmd+S
  // hotkey opens Parameters too so the dialog is reachable while it is closed.
  const handleOpenSaveTemplate = useCallback(() => {
    setShowParams(true);
    setShowSaveTemplate(true);
  }, []);

  const handleEscape = useCallback(() => {
    if (showSaveTemplate) setShowSaveTemplate(false);
    else if (selectedResult) setSelectedResult(null);
  }, [showSaveTemplate, selectedResult, setSelectedResult]);

  useAudioHotkeys({
    tab,
    mode,
    isProcessing,
    hasResults: transcriptions.length > 0 || syntheses.length > 0,
    onRun: handleRun,
    onSaveTemplate: handleOpenSaveTemplate,
    onEscape: handleEscape,
    setTab,
  });

  return (
    <div className="orch-view">
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">Audio</h1>
          <p className="orch-view-subtitle">Speech-to-text transcription and text-to-speech synthesis with built-in local models.</p>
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
        <AudioGeneratorTab
          showParams={showParams}
          setShowParams={setShowParams}
          showSaveTemplate={showSaveTemplate}
          setShowSaveTemplate={setShowSaveTemplate}
          onTranscribe={() => void transcribe()}
          onSynthesize={() => void synthesize()}
        />
      )}
      {tab === 'history' && <AudioHistoryTab />}
      {tab === 'templates' && <AudioTemplatesTab onLoadConfig={() => setTab('generator')} />}
    </div>
  );
}
