import { useVideoStore } from '@/stores/videoStore';
import { PromptCard } from './PromptCard';
import { ActionCard } from './ActionCard';
import { ResultsGallery } from './ResultsGallery';
import { SaveConfigDialog } from './SaveConfigDialog';
import { ParamsPanel } from './ParamsPanel';

interface VideoGeneratorTabProps {
  /** Owned by the panel: the header "Parameters" button shares it. */
  showParams: boolean;
  setShowParams: (show: boolean) => void;
  /** Owned by the panel: the header "Save Config" button shares it. */
  showSaveConfig: boolean;
  setShowSaveConfig: (show: boolean) => void;
  onGenerate: () => void;
}

/** Generator tab layout orchestrator. All state comes from the store or local parts. */
export function VideoGeneratorTab({ showParams, setShowParams, showSaveConfig, setShowSaveConfig, onGenerate }: VideoGeneratorTabProps) {
  return (
    <div className="orch-grid" style={{ gridTemplateColumns: showParams ? '1fr 280px' : '1fr', gap: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <PromptCard />
        <ActionCard onGenerate={onGenerate} />
        <ResultsGallery />
      </div>

      {showSaveConfig && <SaveConfigDialog open={showSaveConfig} onClose={() => setShowSaveConfig(false)} />}
      {showParams && <ParamsPanel onClose={() => setShowParams(false)} />}
    </div>
  );
}
