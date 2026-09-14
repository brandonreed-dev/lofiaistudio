import { Box, Download, Trash2 } from 'lucide-react';
import { EmptyState } from '@/components/ui/feedback';
import { useModel3DStore, type GeneratedModel3D } from '@/stores/model3dStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { formatFor } from '../../Model3DViewer';
import { StarButton } from '../shared/StarButton';
import { ModelDetail } from '../shared/ModelDetail';

/**
 * History tab: generation history list + detail sidebar. Shared slices
 * (star/filter/search) exist in the store already; the reference-image state
 * doesn't apply here.
 */
export function Model3DHistoryTab({ onLoadModelConfig }: { onLoadModelConfig: (model: GeneratedModel3D) => void }) {
  const models = useModel3DStore((s) => s.models);
  const selectedModel = useModel3DStore((s) => s.selectedModel);
  const setSelectedModel = useModel3DStore((s) => s.setSelectedModel);
  const removeModel = useModel3DStore((s) => s.removeModel);
  const clearModels = useModel3DStore((s) => s.clearModels);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const handleRemoveModel = (id: string) => {
    removeModel(id);
    pushToast('Model removed');
  };

  return (
    <div className="orch-grid" style={{ gridTemplateColumns: selectedModel ? '1fr 340px' : '1fr', gap: 14 }}>
      <div className="orch-card">
        <div className="orch-card-header">
          <div className="orch-card-title">Generation History</div>
          {models.length > 0 && <button className="orch-btn xs ghost" onClick={clearModels}><Trash2 size={12} />Clear</button>}
        </div>
        <div className="orch-card-body">
          {models.length === 0 ? (
            <EmptyState title="No generation history" subtitle="Generated models will appear here." />
          ) : (
            <div className="orch-list">
              {models.map((model) => (
                <div key={model.id} className="orch-row" onClick={() => setSelectedModel(model)}>
                  <div className="orch-row-icon"><Box size={16} /></div>
                  <div className="orch-row-main">
                    <div className="orch-row-title">
                      {model.prompt}
                      <span className="orch-chip">{formatFor(model)}</span>
                      {model.seed != null && <span className="orch-chip blue">seed {model.seed}</span>}
                    </div>
                    <div className="orch-row-sub">{model.timestamp.toLocaleString()} &middot; {model.modelId}</div>
                  </div>
                  <div className="orch-row-actions">
                    <StarButton id={model.id} size={14} />
                    <a href={model.url} download target="_blank" rel="noreferrer" className="orch-icon-btn ghost" onClick={(e) => e.stopPropagation()}>
                      <Download size={14} />
                    </a>
                    <button className="orch-icon-btn ghost" onClick={(e) => { e.stopPropagation(); handleRemoveModel(model.id); }}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {selectedModel && (
        <ModelDetail
          model={selectedModel}
          onRemove={() => handleRemoveModel(selectedModel.id)}
          onLoadConfig={() => onLoadModelConfig(selectedModel)}
          onClose={() => setSelectedModel(null)}
        />
      )}
    </div>
  );
}