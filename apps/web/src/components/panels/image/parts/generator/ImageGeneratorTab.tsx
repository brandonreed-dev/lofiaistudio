import { useImageStore } from '@/stores/imageStore';
import { WorkflowSelector } from './WorkflowSelector';
import { AspectRatioRow } from './AspectRatioRow';
import { ModeToggle } from './ModeToggle';
import { ReferenceImageCard } from './ReferenceImageCard';
import { PromptCard } from './PromptCard';
import { ActionCard } from './ActionCard';
import { ResultsGallery } from './ResultsGallery';
import { SaveConfigDialog } from './SaveConfigDialog';
import { ParamsPanel } from './ParamsPanel';

interface ImageGeneratorTabProps {
  /** Owned by the panel: the header "Parameters" button shares it. */
  showParams: boolean;
  setShowParams: (show: boolean) => void;
  /** Owned by the panel: the header "Save Config" button shares it. */
  showSaveConfig: boolean;
  setShowSaveConfig: (show: boolean) => void;
  onGenerate: () => void;
}

/** Generator tab layout orchestrator. All state comes from the store or local parts. */
export function ImageGeneratorTab({ showParams, setShowParams, showSaveConfig, setShowSaveConfig, onGenerate }: ImageGeneratorTabProps) {
  const mode = useImageStore((s) => s.mode);

  return (
    <div className="orch-grid" style={{ gridTemplateColumns: showParams ? '1fr 280px' : '1fr', gap: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <WorkflowSelector />
        <AspectRatioRow />
        <ModeToggle />
        <PromptCard />
        {mode === 'image-to-image' && <ReferenceImageCard />}
        <ActionCard onGenerate={onGenerate} />
        <ResultsGallery />
      </div>

      {showSaveConfig && <SaveConfigDialog open={showSaveConfig} onClose={() => setShowSaveConfig(false)} />}
      {showParams && <ParamsPanel onClose={() => setShowParams(false)} />}
    </div>
  );
}
