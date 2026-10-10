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
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <div className="mb-[22px] flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">Audio</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            Speech-to-text transcription and text-to-speech synthesis with built-in local models.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {tab === 'generator' && (
            <button
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
              onClick={() => setShowParams(!showParams)}
            >
              Parameters
            </button>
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
            {history.length}
          </span>
        </SubTab>
        <SubTab active={tab === 'templates'} onClick={() => setTab('templates')}>
          Templates{' '}
          <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {savedConfigs.length}
          </span>
        </SubTab>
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
