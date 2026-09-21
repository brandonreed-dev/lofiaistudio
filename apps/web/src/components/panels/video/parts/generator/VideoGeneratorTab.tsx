import { useVideoStore, type GeneratedVideo } from '@/stores/videoStore';
import { ModeToggle } from './ModeToggle';
import { ModelSelectCard } from './ModelSelectCard';
import { WorkflowCard } from './WorkflowCard';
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
 * in the stores; the parts only render them.
 */
export function VideoGeneratorTab({ showParams, setShowParams, onLoadVideoConfig, onGenerate }: VideoGeneratorTabProps) {
  const mode = useVideoStore((s) => s.mode);

  return (
    <div className="orch-grid" style={{ gridTemplateColumns: showParams ? '1fr 280px' : '1fr', gap: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <ModeToggle />
        <div className="orch-card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <ModelSelectCard />
            <WorkflowCard />
            <PromptCard />
            {mode === 'image-to-video' && <ReferenceImageCard />}
            <ActionCard onGenerate={onGenerate} />
          </div>
        </div>
        <ResultsGallery onLoadVideoConfig={onLoadVideoConfig} />
      </div>

      {showParams && <ParamsPanel onClose={() => setShowParams(false)} />}
    </div>
  );
}

