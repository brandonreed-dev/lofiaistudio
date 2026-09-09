import { Sparkles, RefreshCw } from 'lucide-react';
import { useVideoStore } from '@/stores/videoStore';
import { useModelStore, useAppStore } from '@/stores';

interface ActionCardProps {
  onGenerate: () => void;
}

/** Generate button + execution mode display. */
export function ActionCard({ onGenerate }: ActionCardProps) {
  const isGenerating = useVideoStore((s) => s.isGenerating);
  const prompt = useVideoStore((s) => s.prompt);
  const selectedVideoModel = useModelStore((s) => s.selectedModel.video);
  const executionMode = useAppStore((s) => s.executionMode);

  return (
    <div className="orch-card" style={{ padding: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 12, color: 'var(--text-2)' }}>Mode: {executionMode}</span>
        <button
          className="orch-btn primary"
          onClick={onGenerate}
          disabled={isGenerating || !prompt.trim() || !selectedVideoModel}
        >
          {isGenerating ? <><RefreshCw size={16} className="animate-spin" />Generating...</> : <><Sparkles size={16} />Generate</>}
        </button>
      </div>
    </div>
  );
}
