import { Box, FileDown, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { Field } from '@/components/ui/field';
import type { GeneratedModel3D } from '@/stores/model3dStore';
import { Model3DViewer, isViewable3DFormat, formatFor } from '../../Model3DViewer';
import { StarButton } from './StarButton';

interface ModelDetailProps {
  model: GeneratedModel3D;
  /** Rendered in the generator's single view; close returns to the grid. */
  onClose?: () => void;
  onRemove?: () => void;
  onLoadConfig?: () => void;
}

/** Detail card for a generated 3D model: viewer, read-only fields, actions. */
export function ModelDetail({ model, onClose, onRemove, onLoadConfig }: ModelDetailProps) {
  const format = formatFor(model);
  const viewable = isViewable3DFormat(format);

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors h-fit">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">Model Detail</div>
        {onClose && (
          <button
            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
            onClick={onClose}
          >
            <X size={14} />
            Close
          </button>
        )}
      </div>
      <div className="p-3">
        {viewable ? (
          <Model3DViewer src={model.url} alt={model.prompt} className="h-[280px] w-full rounded-lg bg-[var(--bg-3)]" />
        ) : (
          <div className="flex h-[280px] flex-col items-center justify-center gap-2 rounded-lg bg-[var(--bg-3)] text-[var(--text-2)]">
            <Box size={48} />
            <span className="text-xs">Preview unavailable for {format.toUpperCase()} — download to view</span>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-3 p-4">
        <Field label="Prompt">
          <textarea
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            rows={2}
            value={model.prompt}
            readOnly
          />
        </Field>
        {model.negativePrompt && (
          <Field label="Negative Prompt">
            <textarea
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              rows={2}
              value={model.negativePrompt}
              readOnly
            />
          </Field>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Field label="Format">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              value={format.toUpperCase()}
              readOnly
            />
          </Field>
          <Field label="Model">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              value={model.modelId}
              readOnly
            />
          </Field>
          {model.seed != null && (
            <Field label="Seed">
              <input
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                value={model.seed}
                readOnly
              />
            </Field>
          )}
          {model.params.steps != null && (
            <Field label="Steps">
              <input
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                value={model.params.steps}
                readOnly
              />
            </Field>
          )}
        </div>
        <span className="text-[11px] text-[var(--text-3)]">{model.timestamp.toLocaleString()}</span>
        <div className="flex gap-1.5">
          <a
            href={model.url}
            download
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] flex-1"
          >
            <FileDown size={14} />
            Download
          </a>
          <StarButton
            id={model.id}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
            size={14}
          />
          {onLoadConfig && (
            <button
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
              onClick={onLoadConfig}
              title="Load config into generator"
            >
              <SlidersHorizontal size={14} />
            </button>
          )}
          {onRemove && (
            <button
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-3 text-[13px] font-semibold text-[var(--red)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={onRemove}
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
