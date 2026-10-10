import { useAudioStore } from '@/stores/audioStore';
import { ModeToggle } from './ModeToggle';
import { SttInputCard } from './SttInputCard';
import { TtsInputCard } from './TtsInputCard';
import { ActionCard } from './ActionCard';
import { ResultList } from './ResultList';
import { ParamsPanel } from './ParamsPanel';

interface AudioGeneratorTabProps {
  /** Owned by the panel: the header "Parameters" button and Ctrl+Enter/Esc hotkeys share it. */
  showParams: boolean;
  setShowParams: (show: boolean) => void;
  /** Owned by the panel: the Parameters "Save Template" button and Ctrl+S share it. */
  showSaveTemplate: boolean;
  setShowSaveTemplate: (show: boolean) => void;
  onTranscribe: () => void;
  onSynthesize: () => void;
}

/** Generator tab layout orchestrator. All state comes from the store or local parts. */
export function AudioGeneratorTab({
  showParams,
  setShowParams,
  showSaveTemplate,
  setShowSaveTemplate,
  onTranscribe,
  onSynthesize,
}: AudioGeneratorTabProps) {
  const mode = useAudioStore((s) => s.mode);
  const errorMessage = useAudioStore((s) => s.errorMessage);

  return (
    <div className={`grid gap-3.5 ${showParams ? 'grid-cols-[1fr_280px]' : ''}`}>
      <div className="flex flex-col gap-3.5">
        <ModeToggle />
        {mode === 'stt' ? <SttInputCard /> : <TtsInputCard />}
        <ActionCard onTranscribe={onTranscribe} onSynthesize={onSynthesize} />
        {errorMessage && (
          <div className="rounded-[10px] border border-[var(--red,#e74c3c)] bg-[var(--bg-1)] p-3">
            <p className="text-[13px] text-[var(--red,#e74c3c)]">
              <strong>Error:</strong> {errorMessage}
            </p>
          </div>
        )}
        <ResultList />
      </div>

      {showParams && (
        <ParamsPanel
          onClose={() => setShowParams(false)}
          showSaveTemplate={showSaveTemplate}
          setShowSaveTemplate={setShowSaveTemplate}
        />
      )}
    </div>
  );
}
