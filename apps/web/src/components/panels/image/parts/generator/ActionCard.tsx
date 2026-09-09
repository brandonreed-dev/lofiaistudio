import { Sparkles, RefreshCw } from 'lucide-react';
import { useImageStore } from '@/stores/imageStore';
import { useAppStore } from '@/stores';

interface ActionCardProps {
  onGenerate: () => void;
}

/** Generate button + execution mode display. */
export function ActionCard({ onGenerate }: ActionCardProps) {
  const isGenerating = useImageStore((s) => s.isGenerating);
  const prompt = useImageStore((s) => s.prompt);
  const executionMode = useAppStore((s) => s.executionMode);

  return (
    <div className="orch-card" style={{ padding: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 12, color: 'var(--text-2)' }}>Mode: {executionMode}</span>
        <button className="orch-btn primary" onClick={onGenerate} disabled={isGenerating || !prompt.trim()} style={{ minWidth: 140 }}>
          {isGenerating ? <><RefreshCw size={16} className="animate-spin" />Generating...</> : <><Sparkles size={16} />Generate</>}
        </button>
      </div>
    </div>
  );
}
