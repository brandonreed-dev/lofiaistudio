import { Sparkles, RefreshCw } from 'lucide-react';
import { useModel3DStore } from '@/stores/model3dStore';
import { useModelStore, useAppStore } from '@/stores';

interface ActionCardProps {
  onGenerate: () => void;
}

/** Status line (selected model + execution mode) + generate button. */
export function ActionCard({ onGenerate }: ActionCardProps) {
  const prompt = useModel3DStore((s) => s.prompt);
  const isGenerating = useModel3DStore((s) => s.isGenerating);
  const model3DList = useModelStore((s) => s.models['3d']);
  const selectedModelId = useModelStore((s) => s.selectedModel['3d']);
  const executionMode = useAppStore((s) => s.executionMode);

  const selectedName = selectedModelId
    ? model3DList.find((m) => m.id === selectedModelId)?.name ?? selectedModelId
    : 'No model selected';

  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
      <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
        {selectedName} &middot; {executionMode}
      </span>
      <button
        className="orch-btn primary"
        onClick={onGenerate}
        disabled={!prompt.trim() || isGenerating || !selectedModelId}
      >
        {isGenerating ? <><RefreshCw size={16} className="animate-spin" /> Generating...</> : <><Sparkles size={16} /> Generate</>}
      </button>
    </div>
  );
}
