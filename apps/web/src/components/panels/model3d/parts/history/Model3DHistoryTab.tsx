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
    <div className={`grid gap-3.5 ${selectedModel ? 'grid-cols-[1fr_340px]' : ''}`}>
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
        <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
            Generation History
          </div>
          {models.length > 0 && (
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={clearModels}
            >
              <Trash2 size={12} />
              Clear
            </button>
          )}
        </div>
        <div className="p-4">
          {models.length === 0 ? (
            <EmptyState title="No generation history" subtitle="Generated models will appear here." />
          ) : (
            <div className="flex flex-col">
              {models.map((model) => (
                <div
                  key={model.id}
                  className="flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors hover:bg-[var(--bg-2)] last:border-b-0"
                >
                  {/* The row carries Star/Download/Delete, so the primary action wraps icon + text. */}
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                    onClick={() => setSelectedModel(model)}
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)]">
                      <Box size={16} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                        {model.prompt}
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-1)]">
                          {formatFor(model)}
                        </span>
                        {model.seed != null && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--blue)]">
                            seed {model.seed}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                        {model.timestamp.toLocaleString()} &middot; {model.modelId}
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center gap-1">
                    <StarButton id={model.id} size={14} />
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
                    <button
                      className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                      onClick={() => handleRemoveModel(model.id)}
                      aria-label={`Delete ${model.prompt}`}
                    >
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
