import { useEffect, useState } from 'react';
import { useModels } from '@/lib/queries/models';
import { Sparkles, RefreshCw } from 'lucide-react';
import { useImageStore } from '@/stores/imageStore';
import { useModelStore, useAppStore } from '@/stores';

interface ActionCardProps {
  onGenerate: () => void;
}

/** Status line (selected model + execution mode) + generate button. */
export function ActionCard({ onGenerate }: ActionCardProps) {
  const prompt = useImageStore((s) => s.prompt);
  const isGenerating = useImageStore((s) => s.isGenerating);
  const { data: imageList = [] } = useModels('image');
  const selectedModelId = useModelStore((s) => s.selectedModel['image']);
  const executionMode = useAppStore((s) => s.executionMode);

  const selectedName = selectedModelId
    ? (imageList.find((m) => m.id === selectedModelId)?.name ?? selectedModelId)
    : 'No model selected';

  // ComfyUI image renders can take a while — show elapsed time so the wait is legible.
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!isGenerating) {
      setElapsed(0);
      return;
    }
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [isGenerating]);

  return (
    <div className="flex items-center justify-between">
      <span className="text-xs text-[var(--text-2)]">
        {selectedName} &middot; {executionMode}
      </span>
      <button
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
        onClick={onGenerate}
        disabled={!prompt.trim() || isGenerating || !selectedModelId}
      >
        {isGenerating ? (
          <>
            <RefreshCw size={16} className="animate-spin" /> Generating…
            {elapsed > 0 && ` (${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')})`}
          </>
        ) : (
          <>
            <Sparkles size={16} /> Generate
          </>
        )}
      </button>
    </div>
  );
}
