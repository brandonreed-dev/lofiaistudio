import { useModel3DStore, type GeneratedModel3D } from '@/stores/model3dStore';
import { ModeToggle } from './ModeToggle';
import { ModelSelectCard } from './ModelSelectCard';
import { WorkflowCard } from './WorkflowCard';
import { PromptCard } from './PromptCard';
import { ReferenceImageCard } from './ReferenceImageCard';
import { ActionCard } from './ActionCard';
import { ResultsGallery } from './ResultsGallery';
import { SavedConfigsCard } from './SavedConfigsCard';
import { ParamsPanel } from './ParamsPanel';

interface Model3DGeneratorTabProps {
  /** Owned by the panel: the header "Parameters" button shares it. */
  showParams: boolean;
  setShowParams: (show: boolean) => void;
  /** Owned by the panel: the header "Save Config" button shares it. */
  showSaveConfig: boolean;
  setShowSaveConfig: (show: boolean) => void;
  /** Panel root: switch to the generator tab (used when loading a config). */
  onLoadModelConfig: (model: GeneratedModel3D) => void;
  onGenerate: () => void;
}

/** Generator tab layout orchestrator. All state comes from the store or local parts. */
export function Model3DGeneratorTab({
  showParams,
  setShowParams,
  showSaveConfig,
  setShowSaveConfig,
  onLoadModelConfig,
  onGenerate,
}: Model3DGeneratorTabProps) {
  const mode = useModel3DStore((s) => s.mode);

  return (
    <div className={`grid gap-3.5 ${showParams ? 'grid-cols-[1fr_300px]' : ''}`}>
      <div className="flex flex-col gap-3.5">
        <ModeToggle />
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-3.5">
          <div className="flex flex-col gap-3">
            <ModelSelectCard />
            <WorkflowCard />
            <PromptCard />
            {mode === 'image-to-3d' && <ReferenceImageCard />}
            <ActionCard onGenerate={onGenerate} />
          </div>
        </div>
        <ResultsGallery onLoadModelConfig={onLoadModelConfig} />
        <SavedConfigsCard open={showSaveConfig} onClose={() => setShowSaveConfig(false)} />
      </div>

      {showParams && <ParamsPanel onClose={() => setShowParams(false)} />}
    </div>
  );
}
