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
import { PromptLibraryTab } from '../shared/library/PromptLibraryTab';
import { TagsTab } from '../shared/library/TagsTab';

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
  const history = useAudioStore((s) => s.history);
  const promptTemplates = useAudioStore((s) => s.promptTemplates);
  const addPromptTemplate = useAudioStore((s) => s.addPromptTemplate);
  const deletePromptTemplate = useAudioStore((s) => s.deletePromptTemplate);
  const setText = useAudioStore((s) => s.setText);
  const getTags = useAudioStore((s) => s.getTags);
  const removeTag = useAudioStore((s) => s.removeTag);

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
    <div className="mx-auto px-7 pb-12 pt-6">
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
      {tab === 'prompts' && (
        <PromptLibraryTab
          prompts={promptTemplates.map((template) => ({
            id: template.id,
            name: template.name,
            prompt: template.text,
            createdAt: template.createdAt,
          }))}
          description="Reusable scripts and transcription notes. Use writes the text into the generator."
          emptyHint="Save a script here, then reuse it for another take."
          onUse={(entry) => {
            setText(entry.prompt);
            setTab('generator');
          }}
          onDelete={deletePromptTemplate}
          onAdd={(draft) => addPromptTemplate(draft.name, draft.prompt)}
        />
      )}
      {tab === 'tags' && (
        <TagsTab
          entries={history.map((result) => ({
            id: result.data.id,
            label: result.type === 'transcription' ? result.data.audioFileName : result.data.text,
            tags: getTags(result.data.id),
            meta: result.type === 'transcription' ? 'Transcript' : 'Speech',
          }))}
          description="Tags assigned to transcripts and synthesized clips. Search, sort by usage, and open the result."
          emptyHint="Add a tag from a result's details, then it appears here."
          onOpen={(id) => {
            const result = history.find((candidate) => candidate.data.id === id);
            if (result) {
              setSelectedResult(result);
              setTab('history');
            }
          }}
          onRemoveTag={removeTag}
        />
      )}
      <AudioTemplateSaveDialog open={showSaveTemplate} onClose={() => setShowSaveTemplate(false)} />
    </div>
  );
}
