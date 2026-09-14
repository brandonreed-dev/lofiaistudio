import { useState } from 'react';
import { Box, Grid3X3, Download, Trash2, ZoomIn } from 'lucide-react';
import { EmptyState } from '@/components/ui/feedback';
import { useModel3DStore, type GeneratedModel3D, type Model3DDensity } from '@/stores/model3dStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { Model3DViewer, formatFor, isViewable } from '../../Model3DViewer';
import { ModelDetail } from '../shared/ModelDetail';
import { StarButton } from '../shared/StarButton';

const DENSITY_COLS: Record<Model3DDensity, string> = {
  compact: 'repeat(4, 1fr)',
  comfortable: 'repeat(3, 1fr)',
  spacious: 'repeat(2, 1fr)',
};

interface ResultsGalleryProps {
  onLoadModelConfig: (model: GeneratedModel3D) => void;
}

/** Generated-models gallery: density menu, grid/single views, clear all. */
export function ResultsGallery({ onLoadModelConfig }: ResultsGalleryProps) {
  const models = useModel3DStore((s) => s.models);
  const selectedModel = useModel3DStore((s) => s.selectedModel);
  const setSelectedModel = useModel3DStore((s) => s.setSelectedModel);
  const viewMode = useModel3DStore((s) => s.viewMode);
  const setViewMode = useModel3DStore((s) => s.setViewMode);
  const density = useModel3DStore((s) => s.density);
  const setDensity = useModel3DStore((s) => s.setDensity);
  const clearModels = useModel3DStore((s) => s.clearModels);
  const isStarred = useModel3DStore((s) => s.isStarred);
  const [showDensity, setShowDensity] = useState(false);

  return (
    <div className="orch-card">
      <div className="orch-card-header">
        <div className="orch-card-title">Generated Models ({models.length})</div>
        <div className="orch-card-actions">
          {models.length > 0 && (
            <div style={{ position: 'relative' }}>
              <button
                className={`orch-icon-btn${showDensity ? ' active' : ''}`}
                title="Gallery density"
                onClick={() => setShowDensity(!showDensity)}
              >
                <Grid3X3 size={14} />
              </button>
              {showDensity && (
                <div style={{
                  position: 'absolute', top: '100%', right: 0, zIndex: 10, minWidth: 140,
                  background: 'var(--bg-1)', border: '1px solid var(--border-c)', borderRadius: 8,
                  boxShadow: '0 4px 12px rgba(0,0,0,0.2)', padding: 4,
                }}>
                  {(['compact', 'comfortable', 'spacious'] as Model3DDensity[]).map((d) => (
                    <button
                      key={d}
                      className={`orch-btn xs${density === d ? '' : ' ghost'}`}
                      onClick={() => { setDensity(d); setShowDensity(false); }}
                      style={density === d ? { background: 'var(--accent)', color: '#fff' } : undefined}
                    >
                      {d === 'compact' ? 'Small' : d === 'spacious' ? 'Large' : 'Medium'}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {models.length > 0 && (
            <>
              <button
                className={`orch-icon-btn${viewMode === 'single' ? ' active' : ''}`}
                title="Single view"
                onClick={() => setViewMode('single')}
              >
                <ZoomIn size={14} />
              </button>
              <button className="orch-icon-btn" title="Clear all" onClick={clearModels}>
                <Trash2 size={14} />
              </button>
            </>
          )}
        </div>
      </div>
      <div className="orch-card-body">
        <GalleryBody onLoadModelConfig={onLoadModelConfig} />
      </div>
    </div>
  );
}

/** Grid of generated models, or the single-view detail. */
function GalleryBody({ onLoadModelConfig }: { onLoadModelConfig: (model: GeneratedModel3D) => void }) {
  const models = useModel3DStore((s) => s.models);
  const selectedModel = useModel3DStore((s) => s.selectedModel);
  const setSelectedModel = useModel3DStore((s) => s.setSelectedModel);
  const viewMode = useModel3DStore((s) => s.viewMode);
  const setViewMode = useModel3DStore((s) => s.setViewMode);
  const density = useModel3DStore((s) => s.density);
  const isStarred = useModel3DStore((s) => s.isStarred);
  const removeModel = useModel3DStore((s) => s.removeModel);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const handleRemoveModel = (id: string) => {
    removeModel(id);
    pushToast('Model removed');
  };

  if (models.length === 0) {
    return <EmptyState title="No 3D models generated yet" subtitle="Run a generation to populate the gallery." />;
  }

  if (viewMode === 'single') {
    if (!selectedModel) return <EmptyState title="Select a model to view" />;
    return (
      <ModelDetail
        model={selectedModel}
        onRemove={() => handleRemoveModel(selectedModel.id)}
        onLoadConfig={() => onLoadModelConfig(selectedModel)}
        onClose={() => setViewMode('grid')}
      />
    );
  }

  return (
    <div className="orch-grid" style={{ gridTemplateColumns: DENSITY_COLS[density], gap: 12 }}>
      {models.map((model) => {
        const viewable = isViewable(model);
        return (
          <div key={model.id} style={{ border: '1px solid var(--border-c)', borderRadius: 8, overflow: 'hidden', background: 'var(--bg-3)' }}>
            <div
              style={{ aspectRatio: '1', cursor: 'pointer', position: 'relative' }}
              onClick={() => { setSelectedModel(model); setViewMode('single'); }}
            >
              {viewable ? (
                <Model3DViewer src={model.url} className="w-full h-full" />
              ) : (
                <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Box size={40} />
                </div>
              )}
              <div
                style={{
                  position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.5)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                  opacity: 0, transition: 'opacity 0.15s',
                }}
                onMouseEnter={(e) => { (e.currentTarget as HTMLDivElement).style.opacity = '1'; }}
                onMouseLeave={(e) => { (e.currentTarget as HTMLDivElement).style.opacity = '0'; }}
              >
                <StarButton id={model.id} size={14} />
                <button
                  className="orch-icon-btn"
                  onClick={(e) => { e.stopPropagation(); setSelectedModel(model); setViewMode('single'); }}
                >
                  <ZoomIn size={14} />
                </button>
                <a
                  href={model.url}
                  download
                  target="_blank"
                  rel="noreferrer"
                  className="orch-icon-btn"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Download size={14} />
                </a>
              </div>
            </div>
            <div style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 12, color: 'var(--text-1)' }}>{model.prompt}</span>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="orch-chip">{formatFor(model)}</span>
                {isStarred(model.id) && <span className="orch-chip amber">★</span>}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
