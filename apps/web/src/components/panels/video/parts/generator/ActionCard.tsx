import { useEffect, useState } from 'react';
import { Sparkles, RefreshCw } from 'lucide-react';
import { useVideoStore } from '@/stores/videoStore';
import { useModelStore, useAppStore } from '@/stores';

interface ActionCardProps {
  onGenerate: () => void;
}

/** Status line (model + mode + execution mode) + generate button. */
export function ActionCard({ onGenerate }: ActionCardProps) {
  const prompt = useVideoStore((s) => s.prompt);
  const isGenerating = useVideoStore((s) => s.isGenerating);
  const mode = useVideoStore((s) => s.mode);
  const referenceImage = useVideoStore((s) => s.referenceImage);
  const videoList = useModelStore((s) => s.models['video']);
  const selectedModelId = useModelStore((s) => s.selectedModel['video']);
  const executionMode = useAppStore((s) => s.executionMode);

  const selectedName = selectedModelId
    ? videoList.find((m) => m.id === selectedModelId)?.name ?? selectedModelId
    : 'No model selected';
  const missingReference = mode === 'image-to-video' && !referenceImage;

  // Wan renders are minutes long — show elapsed time so the wait is legible.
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
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
        {selectedName} &middot; {mode} &middot; {executionMode}
        {missingReference && ' — add a reference image'}
      </span>
      <button
        className="orch-btn primary"
        onClick={onGenerate}
        disabled={!prompt.trim() || isGenerating || !selectedModelId || missingReference}
      >
        {isGenerating ? (
          <>
            <RefreshCw size={16} className="animate-spin" /> Generating…
            {elapsed > 0 && ` (${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')})`}
          </>
        ) : (
          <><Sparkles size={16} /> Generate</>
        )}
      </button>
    </div>
  );
}

