import type { RefObject } from 'react';
import { useModel3DStore } from '@/stores/model3dStore';
import type { Model3DActions } from '../../hooks/useModel3DActions';
import { Model3DDetailsPanel } from './Model3DDetailsPanel';
import { Model3DParamsRail } from './Model3DParamsRail';
import { Model3DPromptComposer } from './Model3DPromptComposer';
import { Model3DStrip } from './Model3DStrip';
import { Model3DViewport } from './Model3DViewport';

interface Model3DGeneratorTabProps {
  /** Owned by the panel: the header's Parameters button shares it. */
  showParams: boolean;
  setShowParams: (show: boolean) => void;
  /** Everything the tiles and the viewport can do to a model. */
  actions: Model3DActions;
  onGenerate: () => void;
  /** Opens the panel's one Save-template dialog. */
  onSaveTemplate: () => void;
  /** The prompt box, so the `/` hotkey can focus it. */
  promptRef: RefObject<HTMLTextAreaElement>;
}

/**
 * Generator tab layout orchestrator: the viewport, the session strip, the
 * selected model's details, the composer and the parameters rail.
 *
 * The viewport shows the explicitly selected model, falling back to the newest —
 * the same value the tiles highlight — so the three can never disagree. All state
 * comes from the store or from the parts.
 */
export function Model3DGeneratorTab({
  showParams,
  setShowParams,
  actions,
  onGenerate,
  onSaveTemplate,
  promptRef,
}: Model3DGeneratorTabProps) {
  const setPrompt = useModel3DStore((s) => s.setPrompt);
  const models = useModel3DStore((s) => s.models);
  const selectedModel = useModel3DStore((s) => s.selectedModel);
  const activeModel = selectedModel ?? models[0] ?? null;

  return (
    <div className={`grid items-start gap-3.5 ${showParams ? 'grid-cols-[minmax(0,1fr)_318px]' : ''}`}>
      <div className="flex min-w-0 flex-col gap-3.5">
        <div className="flex min-h-[38vh] flex-col">
          <Model3DViewport model={activeModel} onPickExample={setPrompt} onExport={actions.download} />
        </div>
        <Model3DStrip actions={actions} />
        <Model3DDetailsPanel model={activeModel} actions={actions} />
        <Model3DPromptComposer onGenerate={onGenerate} promptRef={promptRef} />
      </div>
      {showParams && <Model3DParamsRail onClose={() => setShowParams(false)} onSaveTemplate={onSaveTemplate} />}
    </div>
  );
}
