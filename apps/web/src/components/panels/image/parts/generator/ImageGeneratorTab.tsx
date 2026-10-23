import type { RefObject } from 'react';
import { useImageStore } from '@/stores/imageStore';
import type { ImageActions } from '../../hooks/useImageActions';
import { ImageParamsRail } from './ImageParamsRail';
import { ImagePromptComposer } from './ImagePromptComposer';
import { ImageResultsGrid } from './ImageResultsGrid';

interface ImageGeneratorTabProps {
  /** Owned by the panel: the header's Parameters button shares it. */
  showParams: boolean;
  setShowParams: (show: boolean) => void;
  /** Everything the tiles and the lightbox can do to an image. */
  actions: ImageActions;
  onGenerate: () => void;
  /** The prompt box, so the `/` hotkey can focus it. */
  promptRef: RefObject<HTMLTextAreaElement>;
}

/**
 * Generator tab layout orchestrator: the results grid, the composer and the
 * parameters rail. All state comes from the store or from the parts.
 */
export function ImageGeneratorTab({
  showParams,
  setShowParams,
  actions,
  onGenerate,
  promptRef,
}: ImageGeneratorTabProps) {
  const setPrompt = useImageStore((s) => s.setPrompt);

  return (
    <div className={`grid items-start gap-3.5 ${showParams ? 'grid-cols-[minmax(0,1fr)_318px]' : ''}`}>
      <div className="flex min-w-0 flex-col gap-3.5">
        <div className="flex min-h-[38vh] flex-col p-5 rounded-2xl border border-[var(--border-c)] bg-[var(--bg-2)]">
          <ImageResultsGrid actions={actions} onPickExample={setPrompt} />
        </div>
        <ImagePromptComposer onGenerate={onGenerate} promptRef={promptRef} />
      </div>
      {showParams && <ImageParamsRail onClose={() => setShowParams(false)} />}
    </div>
  );
}
