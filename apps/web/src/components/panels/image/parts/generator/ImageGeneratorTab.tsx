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
export function ImageGeneratorTab({
  showParams,
  setShowParams,
  onLoadImageConfig,
  onGenerate,
}: ImageGeneratorTabProps) {
  return (
    <div className={`grid gap-3.5 ${showParams ? 'grid-cols-[1fr_280px]' : ''}`}>
      <div className="flex flex-col gap-3.5">
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-3.5">
          <div className="flex flex-col gap-3">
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
