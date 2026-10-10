import type { GeneratedVideo } from '@/stores/videoStore';
import { PromptCard } from './PromptCard';
import { ReferenceImageCard } from './ReferenceImageCard';
import { ActionCard } from './ActionCard';
import { ResultsGallery } from './ResultsGallery';
import { ParamsPanel } from './ParamsPanel';

interface VideoGeneratorTabProps {
  /** Owned by the panel: the header "Parameters" button shares it. */
  showParams: boolean;
  setShowParams: (show: boolean) => void;
  /** Panel root: switch to the generator tab (used when loading a config). */
  onLoadVideoConfig: (video: GeneratedVideo) => void;
  onGenerate: () => void;
}

/**
 * Generator tab layout orchestrator. Model/workflow/params selection all live
 * in the stores; the parts only render them. The reference image is optional —
 * adding one flips the flow to image-to-video (see `videoModeFor`).
 */
export function VideoGeneratorTab({
  showParams,
  setShowParams,
  onLoadVideoConfig,
  onGenerate,
}: VideoGeneratorTabProps) {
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
        <ResultsGallery onLoadVideoConfig={onLoadVideoConfig} />
      </div>

      {showParams && <ParamsPanel onClose={() => setShowParams(false)} />}
    </div>
  );
}
