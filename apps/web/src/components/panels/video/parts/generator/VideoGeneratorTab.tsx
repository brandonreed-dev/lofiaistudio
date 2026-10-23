import type { RefObject } from 'react';
import { useVideoStore } from '@/stores/videoStore';
import type { VideoActions } from '../../hooks/useVideoActions';
import { VideoParamsRail } from './VideoParamsRail';
import { VideoPromptComposer } from './VideoPromptComposer';
import { VideoResultsGrid } from './VideoResultsGrid';

interface VideoGeneratorTabProps {
  /** Owned by the panel: the header's Parameters button shares it. */
  showParams: boolean;
  setShowParams: (show: boolean) => void;
  /** Everything the tiles and the lightbox can do to a clip. */
  actions: VideoActions;
  onGenerate: () => void;
  /** Opens the panel's one Save-template dialog. */
  onSaveTemplate: () => void;
  /** The prompt box, so the `/` hotkey can focus it. */
  promptRef: RefObject<HTMLTextAreaElement>;
}

/**
 * Generator tab layout orchestrator: the results grid, the composer and the
 * parameters rail. All state comes from the store or from the parts.
 */
export function VideoGeneratorTab({
  showParams,
  setShowParams,
  actions,
  onGenerate,
  onSaveTemplate,
  promptRef,
}: VideoGeneratorTabProps) {
  const setPrompt = useVideoStore((s) => s.setPrompt);

  return (
    <div className={`grid items-start gap-3.5 ${showParams ? 'grid-cols-[minmax(0,1fr)_318px]' : ''}`}>
      <div className="flex min-w-0 flex-col gap-3.5 ">
        <div className="flex min-h-[38vh] flex-col p-5 rounded-2xl border border-[var(--border-c)] bg-[var(--bg-2)]">
          <VideoResultsGrid actions={actions} onPickExample={setPrompt} />
        </div>
        <VideoPromptComposer onGenerate={onGenerate} promptRef={promptRef} />
      </div>
      {showParams && <VideoParamsRail onClose={() => setShowParams(false)} onSaveTemplate={onSaveTemplate} />}
    </div>
  );
}
