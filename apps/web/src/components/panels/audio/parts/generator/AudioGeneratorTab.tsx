import { useAudioStore } from '@/stores/audioStore';
import type { AudioActions } from '../../hooks/useAudioActions';
import { AudioParamsRail } from './AudioParamsRail';
import { AudioResultList } from './AudioResultList';
import { ModeCards } from './ModeCards';
import { RunRow } from './RunRow';
import { SttInputCard } from './SttInputCard';
import { TtsInputCard } from './TtsInputCard';

interface AudioGeneratorTabProps {
  /** Owned by the panel: the header's Parameters button and Esc share it. */
  showParams: boolean;
  setShowParams: (show: boolean) => void;
  /** Owned by the panel: the rail, the Templates tab and Ctrl/Cmd+S share it. */
  onSaveTemplate: () => void;
  /** Everything the result cards can do to a result. */
  actions: AudioActions;
  onTranscribe: () => void;
  onSynthesize: () => void;
}

/**
 * Generator tab layout orchestrator: the direction cards, the input card, the run
 * row, the results and the parameters rail. All state comes from the store or
 * from the parts.
 */
export function AudioGeneratorTab({
  showParams,
  setShowParams,
  onSaveTemplate,
  actions,
  onTranscribe,
  onSynthesize,
}: AudioGeneratorTabProps) {
  const mode = useAudioStore((s) => s.mode);
  const setMode = useAudioStore((s) => s.setMode);
  const errorMessage = useAudioStore((s) => s.errorMessage);

  return (
    <div className={`grid items-start gap-3.5 ${showParams ? 'grid-cols-[minmax(0,1fr)_318px]' : ''}`}>
      <div className="flex min-w-0 flex-col gap-3.5">
        <ModeCards mode={mode} setMode={setMode} />
        {mode === 'stt' ? <SttInputCard /> : <TtsInputCard onSaveText={actions.saveText} />}
        <RunRow onTranscribe={onTranscribe} onSynthesize={onSynthesize} />
        {errorMessage && (
          <div className="rounded-[10px] border border-[var(--red)] bg-[var(--bg-1)] p-3">
            <p className="text-[13px] text-[var(--red)]">
              <strong>Error:</strong> {errorMessage}
            </p>
          </div>
        )}
        <AudioResultList actions={actions} />
      </div>

      {showParams && <AudioParamsRail onClose={() => setShowParams(false)} onSaveTemplate={onSaveTemplate} />}
    </div>
  );
}
