import type { Model } from '@lofiaistudio/shared';
import { cn } from '@/lib/utils';
import { formatBytes } from '@/components/ui/feedback';
import { isBuiltinRuntime, modelKey, modelQuantization, modelSizeBytes, runtimeLabel } from '../../modelPanelHelpers';
import { ModelIcon, ModelStatusChip } from '../shared/ModelBadges';

interface ModelGridProps {
  models: Model[];
  selectedKey: string | null;
  onOpen: (model: Model) => void;
}

/** The Installed list as cards — the same row data, laid out in a grid. */
export function ModelGrid({ models, selectedKey, onOpen }: ModelGridProps) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-2.5 p-3">
      {models.map((model) => {
        const key = modelKey(model);
        const selected = key === selectedKey;
        const size = modelSizeBytes(model);
        const quantization = modelQuantization(model);
        return (
          <button
            key={key}
            type="button"
            aria-current={selected ? 'true' : undefined}
            className={cn(
              'flex w-full cursor-pointer flex-col gap-2.5 rounded-[10px] border bg-[var(--bg-1)] p-3.5 text-left transition-colors hover:border-[var(--accent)]',
              selected ? 'border-[var(--accent)]' : 'border-[var(--border-c)]',
            )}
            onClick={() => onOpen(model)}
          >
            <div className="flex items-start gap-2.5">
              <ModelIcon modality={model.modality} size={36} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-semibold">{model.name}</div>
                <div className="truncate text-[11.5px] text-[var(--text-2)]">
                  {runtimeLabel(model.runtime)}
                  {isBuiltinRuntime(model.runtime) ? ' · built-in' : ''}
                </div>
              </div>
              <ModelStatusChip status={model.status} />
            </div>
            <div className="flex flex-wrap items-center gap-3 border-t border-[var(--border-c)] pt-2.5 text-[11.5px] text-[var(--text-2)]">
              <span>{size === undefined ? 'Size unknown' : formatBytes(size)}</span>
              {quantization && <span>{quantization}</span>}
            </div>
          </button>
        );
      })}
    </div>
  );
}
