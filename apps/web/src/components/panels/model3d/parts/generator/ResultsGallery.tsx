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
  const viewMode = useModel3DStore((s) => s.viewMode);
  const setViewMode = useModel3DStore((s) => s.setViewMode);
  const density = useModel3DStore((s) => s.density);
  const setDensity = useModel3DStore((s) => s.setDensity);
  const clearModels = useModel3DStore((s) => s.clearModels);
  const [showDensity, setShowDensity] = useState(false);

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          Generated Models ({models.length})
        </div>
        <div className="flex gap-1">
          {models.length > 0 && (
            <div className="relative">
              <button
                className={
                  showDensity
                    ? 'relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-[var(--bg-3)] text-[var(--text-0)] transition-colors'
                    : 'relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]'
                }
                title="Gallery density"
                onClick={() => setShowDensity(!showDensity)}
              >
                <Grid3X3 size={14} />
              </button>
              {showDensity && (
                <div className="absolute right-0 top-full z-10 min-w-[140px] rounded-lg border border-[var(--border-c)] bg-[var(--bg-1)] p-1 shadow-[0_4px_12px_rgba(0,0,0,0.2)]">
                  {(['compact', 'comfortable', 'spacious'] as Model3DDensity[]).map((d) => (
                    <button
                      key={d}
                      className={
                        density === d
                          ? 'inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--accent)] px-2 text-xs font-semibold text-white transition-colors'
                          : 'inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]'
                      }
                      onClick={() => {
                        setDensity(d);
                        setShowDensity(false);
                      }}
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
                className={
                  viewMode === 'single'
                    ? 'relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-[var(--bg-3)] text-[var(--text-0)] transition-colors'
                    : 'relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]'
                }
                title="Single view"
                onClick={() => setViewMode('single')}
              >
                <ZoomIn size={14} />
              </button>
              <button
                className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                title="Clear all"
                onClick={clearModels}
              >
                <Trash2 size={14} />
              </button>
            </>
          )}
        </div>
      </div>
      <div className="p-4">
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

  // Hover is tracked here rather than on the overlay, because the overlay has to
  // be transparent to pointer events so the viewer underneath stays draggable.
  const [hoveredModelId, setHoveredModelId] = useState<string | null>(null);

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
    <div className="grid gap-3" style={{ gridTemplateColumns: DENSITY_COLS[density] }}>
      {models.map((model) => {
        const viewable = isViewable(model);
        return (
          <div key={model.id} className="overflow-hidden rounded-lg border border-[var(--border-c)] bg-[var(--bg-3)]">
            {/*
              The tile is not itself clickable. Its media is an interactive
              <model-viewer> with camera-controls, so a click on the tile is
              ambiguous with the start of a drag -- and wrapping the viewer in a
              button would swallow the drag outright. "Open in single view" is
              the ZoomIn control in the overlay instead.
            */}
            <div
              className="relative aspect-square"
              onMouseEnter={() => setHoveredModelId(model.id)}
              onMouseLeave={() => setHoveredModelId(null)}
            >
              {viewable ? (
                <Model3DViewer src={model.url} className="w-full h-full" />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <Box size={40} />
                </div>
              )}
              {/*
                The overlay covers the whole tile, so it must not take pointer
                events or it would block the viewer's camera controls. Only the
                controls themselves are clickable.
              */}
              <div
                className={`pointer-events-none absolute inset-0 flex items-center justify-center gap-2 bg-black/50 transition-opacity ${
                  hoveredModelId === model.id ? 'opacity-100' : 'opacity-0'
                }`}
              >
                <span className="pointer-events-auto flex items-center gap-2">
                  <StarButton id={model.id} size={14} />
                  <button
                    className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                    onClick={() => {
                      setSelectedModel(model);
                      setViewMode('single');
                    }}
                    aria-label={`Open ${model.prompt} in single view`}
                  >
                    <ZoomIn size={14} />
                  </button>
                  <a
                    href={model.url}
                    download
                    target="_blank"
                    rel="noreferrer"
                    className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                    aria-label={`Download ${model.prompt}`}
                  >
                    <Download size={14} />
                  </a>
                </span>
              </div>
            </div>
            <div className="flex flex-col gap-1 p-2">
              <span className="text-xs text-[var(--text-1)]">{model.prompt}</span>
              <div className="flex justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-1)]">
                  {formatFor(model)}
                </span>
                {isStarred(model.id) && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--amber)]">
                    ★
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
