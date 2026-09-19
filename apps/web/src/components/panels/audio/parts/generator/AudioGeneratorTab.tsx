import { useAudioStore } from '@/stores/audioStore';
import { ModeToggle } from './ModeToggle';
import { SttInputCard } from './SttInputCard';
import { TtsInputCard } from './TtsInputCard';
import { ActionCard } from './ActionCard';
import { ResultList } from './ResultList';
import { SaveConfigDialog } from './SaveConfigDialog';
import { SavedConfigsCard } from './SavedConfigsCard';
import { ParamsPanel } from './ParamsPanel';

interface AudioGeneratorTabProps {
  /** Owned by the panel: the header "Parameters" button and Ctrl+Enter/Esc hotkeys share it. */
  showParams: boolean;
  setShowParams: (show: boolean) => void;
  /** Owned by the panel: the header "Save Config" button and Ctrl+S share it. */
  showSaveConfig: boolean;
  setShowSaveConfig: (show: boolean) => void;
  onTranscribe: () => void;
  onSynthesize: () => void;
}

/** Generator tab layout orchestrator. All state comes from the store or local parts. */
export function AudioGeneratorTab({ showParams, setShowParams, showSaveConfig, setShowSaveConfig, onTranscribe, onSynthesize }: AudioGeneratorTabProps) {
  const mode = useAudioStore((s) => s.mode);
  const isProcessing = useAudioStore((s) => s.isProcessing);
  const errorMessage = useAudioStore((s) => s.errorMessage);

  return (
    <div className="orch-grid" style={{ gridTemplateColumns: showParams ? '1fr 280px' : '1fr', gap: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <ModeToggle />
        {mode === 'stt' ? <SttInputCard /> : <TtsInputCard />}
        <ActionCard onTranscribe={onTranscribe} onSynthesize={onSynthesize} />
        {errorMessage && (
          <div className="orch-card" style={{ padding: 12, border: '1px solid var(--red, #e74c3c)' }}>
            <p style={{ fontSize: 13, color: 'var(--red, #e74c3c)' }}><strong>Error:</strong> {errorMessage}</p>
            <p style={{ fontSize: 11, color: 'var(--text-2)', marginTop: 4 }}>
              Built-in speech models run via transformers.js — download an ONNX STT/TTS model in Models → Catalog, then Load it.
            </p>
          </div>
        )}
        <ResultList />
      </div>

      {showSaveConfig && <SaveConfigDialog open={showSaveConfig} onClose={() => setShowSaveConfig(false)} />}
      <SavedConfigsCard />
      {showParams && <ParamsPanel onClose={() => setShowParams(false)} />}
    </div>
  );
}
