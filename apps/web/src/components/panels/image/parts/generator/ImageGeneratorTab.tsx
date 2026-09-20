import { useImageStore, type GeneratedImage } from '@/stores/imageStore';
import { WorkflowCard } from './WorkflowCard';
import { ModelSelectCard } from './ModelSelectCard';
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
  /** Panel root: switch to the generator tab (used when loading a config). */
  onLoadImageConfig: (image: GeneratedImage) => void;
  onGenerate: () => void;
}

/** Generator tab layout orchestrator. All state comes from the store or local parts. */
export function ImageGeneratorTab({ showParams, setShowParams, showSaveConfig, setShowSaveConfig, onLoadImageConfig, onGenerate }: ImageGeneratorTabProps) {
  const mode = useImageStore((s) => s.mode);

  return (
    <div className="orch-grid" style={{ gridTemplateColumns: showParams ? '1fr 280px' : '1fr', gap: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <ModeToggle />
        <div className="orch-card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <ModelSelectCard />
            <WorkflowCard />
            <AspectRatioRow />
            <PromptCard />
            {mode === 'image-to-image' && <ReferenceImageCard />}
            <ActionCard onGenerate={onGenerate} />
          </div>
        </div>
        <ResultsGallery onLoadImageConfig={onLoadImageConfig} />
      </div>

      {showSaveConfig && <SaveConfigDialog open={showSaveConfig} onClose={() => setShowSaveConfig(false)} />}
      {showParams && <ParamsPanel onClose={() => setShowParams(false)} />}
    </div>
  );
}
