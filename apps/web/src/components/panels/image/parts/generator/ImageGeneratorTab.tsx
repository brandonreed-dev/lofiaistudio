import type { GeneratedImage } from '@/stores/imageStore';
import { ReferenceImageCard } from './ReferenceImageCard';
import { PromptCard } from './PromptCard';
import { ActionCard } from './ActionCard';
import { ResultsGallery } from './ResultsGallery';
import { ParamsPanel } from './ParamsPanel';

interface ImageGeneratorTabProps {
  /** Owned by the panel: the header "Parameters" button shares it. */
  showParams: boolean;
  setShowParams: (show: boolean) => void;
  /** Panel root: switch to the generator tab (used when loading a config). */
  onLoadImageConfig: (image: GeneratedImage) => void;
  onGenerate: () => void;
}

/** Generator tab layout orchestrator. All state comes from the store or local parts. */
export function ImageGeneratorTab({ showParams, setShowParams, onLoadImageConfig, onGenerate }: ImageGeneratorTabProps) {

  return (
    <div className="orch-grid" style={{ gridTemplateColumns: showParams ? '1fr 280px' : '1fr', gap: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="orch-card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <PromptCard />
            <ReferenceImageCard />
            <ActionCard onGenerate={onGenerate} />
          </div>
        </div>
        <ResultsGallery onLoadImageConfig={onLoadImageConfig} />
      </div>

      {showParams && <ParamsPanel onClose={() => setShowParams(false)} />}
    </div>
  );
}
