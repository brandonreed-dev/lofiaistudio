import { useCallback, useState } from 'react';
import { useAudioStore } from '@/stores/audioStore';
import type { AudioPanelTab } from './types';
import { useAudioModels } from './hooks/useAudioModels';
import { useAudioGeneration } from './hooks/useAudioGeneration';
import { useAudioActions } from './hooks/useAudioActions';
import { useAudioHotkeys } from './hooks/useAudioHotkeys';
import { AudioHeader } from './parts/AudioHeader';
import { AudioGeneratorTab } from './parts/generator/AudioGeneratorTab';
import { AudioHistoryTab } from './parts/history/AudioHistoryTab';
import { AudioTemplatesTab } from './parts/templates/AudioTemplatesTab';
import { AudioTemplateSaveDialog } from './parts/templates/AudioTemplateSaveDialog';

/**
 * Audio panel root. Composes the focused hooks (models, generation, actions,
 * hotkeys) and owns only the state that is truly cross-component: the active tab,
 * the parameters-rail flag and the save-template dialog.
 *
 * The dialog lives here rather than in the rail, so the rail's button, the
 * Templates tab's "From current settings" button and the Ctrl/Cmd+S hotkey all
 * open the same one — and Ctrl+S no longer has to force the rail open to reach it.
 *
 * Everything else lives in `useAudioStore` or in the part that renders it.
 */
export function AudioPanel() {
  useAudioModels();
  const { transcribe, synthesize } = useAudioGeneration();
  const actions = useAudioActions();

  const [tab, setTab] = useState<AudioPanelTab>('generator');
  const [showParams, setShowParams] = useState(false);
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);

  const mode = useAudioStore((s) => s.mode);
  const isProcessing = useAudioStore((s) => s.isProcessing);
  const selectedResult = useAudioStore((s) => s.selectedResult);
  const setSelectedResult = useAudioStore((s) => s.setSelectedResult);

  const handleRun = useCallback(() => {
    if (mode === 'stt') void transcribe();
    else void synthesize();
  }, [mode, transcribe, synthesize]);

  useAudioHotkeys({
    tab,
    isProcessing,
    onRun: handleRun,
    onSaveTemplate: () => setShowSaveTemplate(true),
    // Topmost overlay first: the save dialog, then the history detail, then the rail.
    onEscape: () => {
      if (showSaveTemplate) setShowSaveTemplate(false);
      else if (selectedResult) setSelectedResult(null);
      else if (tab === 'generator') setShowParams(false);
    },
    setTab,
  });

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <AudioHeader
        tab={tab}
        onTab={setTab}
        showParams={showParams}
        onToggleParams={() => setShowParams((open) => !open)}
      />
      {tab === 'generator' && (
        <AudioGeneratorTab
          showParams={showParams}
          setShowParams={setShowParams}
          onSaveTemplate={() => setShowSaveTemplate(true)}
          actions={actions}
          onTranscribe={() => void transcribe()}
          onSynthesize={() => void synthesize()}
        />
      )}
      {tab === 'history' && <AudioHistoryTab actions={actions} />}
      {tab === 'templates' && (
        <AudioTemplatesTab onLoadConfig={() => setTab('generator')} onSaveTemplate={() => setShowSaveTemplate(true)} />
      )}
      <AudioTemplateSaveDialog open={showSaveTemplate} onClose={() => setShowSaveTemplate(false)} />
    </div>
  );
}
