import { Trash2, X } from 'lucide-react';
import type { Model, Modality } from '@lofiaistudio/shared';
import type { View } from '@/routes/viewTypes';
import {
  describeModel,
  isStudioManagedModel,
  loadActionHint,
  loadActionKind,
  loadActionLabel,
  runtimeLabel,
} from '../../modelPanelHelpers';
import type { ModelLoadActions } from '../../hooks/useModelLoadActions';
import { ModelIcon, ModelStatusChip } from '../shared/ModelBadges';

interface ModelDetailsDrawerProps {
  model: Model | null;
  loadActions: ModelLoadActions;
  /** True while the delete request is in flight. */
  deleting: boolean;
  onClose: () => void;
  onUse: (model: Model) => void;
  onDelete: (model: Model) => void;
}

/** Where "Use in …" sends you, per modality. */
const USE_TARGET: Record<Modality, { view: View; label: string }> = {
  text: { view: 'text', label: 'Use in Chat' },
  image: { view: 'image', label: 'Use in Image' },
  audio: { view: 'audio', label: 'Use in Audio' },
  video: { view: 'video', label: 'Use in Video' },
  '3d': { view: '3d', label: 'Use in 3D Models' },
};

const GHOST_BUTTON =
  'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors disabled:cursor-not-allowed disabled:opacity-50';

const PRIMARY_BUTTON =
  'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50';

/**
 * The model details overlay — the panel's one load/unload surface.
 *
 * Load/unload is here rather than in the list because half the runtimes cannot
 * honour it: `loadSemantics` decides whether the button says "Load into memory",
 * "Pull model", or nothing at all, and the caption under it says why. The action
 * reports what the endpoint answered, so a refusal is visible instead of leaving
 * the row looking unchanged.
 */
export function ModelDetailsDrawer({
  model,
  loadActions,
  deleting,
  onClose,
  onUse,
  onDelete,
}: ModelDetailsDrawerProps) {
  if (!model) return null;

  const actionLabel = loadActionLabel(model);
  const actionKind = loadActionKind(model);
  const pending = loadActions.pendingId === model.id;
  const busy = pending || model.status === 'loading';
  const target = USE_TARGET[model.modality];
  const studioManaged = isStudioManagedModel(model);
  const deleteBlocked = model.status === 'loaded' || model.status === 'loading';

  return (
    <aside
      aria-label="Model details"
      className="absolute inset-y-0 right-0 z-20 flex w-[380px] max-w-full flex-col overflow-y-auto border-l border-[var(--border-c)] bg-[var(--bg-1)] shadow-[-8px_0_24px_rgba(0,0,0,0.2)]"
    >
      <div className="flex items-center gap-2.5 border-b border-[var(--border-c)] px-4 py-3">
        <h2 className="text-sm font-semibold">Model details</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close model details"
          title="Close model details"
          className="ml-auto flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)]"
        >
          <X size={16} />
        </button>
      </div>

      <div className="flex flex-col gap-4 p-4">
        <div className="flex items-start gap-3">
          <ModelIcon modality={model.modality} size={44} />
          <div className="min-w-0">
            <h3 className="block break-words text-[15px] font-bold">{model.name}</h3>
            <span className="text-[11.5px] text-[var(--text-2)]">{runtimeLabel(model.runtime)}</span>
          </div>
        </div>

        <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-[13px]">
          {describeModel(model).map((row) => (
            <div key={row.label} className="contents">
              <dt className="text-[var(--text-2)]">{row.label}</dt>
              <dd className="m-0 break-words">{row.value}</dd>
            </div>
          ))}
          <dt className="text-[var(--text-2)]">Load state</dt>
          <dd className="m-0">
            <ModelStatusChip status={model.status} />
          </dd>
        </dl>

        <div className="flex flex-col gap-2">
          {actionLabel && actionKind ? (
            <>
              <button
                type="button"
                className={PRIMARY_BUTTON}
                disabled={busy}
                onClick={() => void loadActions.run(model, actionKind)}
              >
                {busy ? 'Working…' : actionLabel}
              </button>
              <span className="text-[11.5px] text-[var(--text-3)]">{loadActionHint(model)}</span>
            </>
          ) : (
            <span className="rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-2 text-[11.5px] text-[var(--text-2)]">
              {loadActionHint(model)}
            </span>
          )}

          {loadActions.error && <span className="text-[12px] text-[var(--red)]">{loadActions.error}</span>}
        </div>

        <div className="flex flex-col gap-2 border-t border-[var(--border-c)] pt-3">
          <button type="button" className={GHOST_BUTTON} onClick={() => onUse(model)}>
            {target.label}
          </button>

          {studioManaged ? (
            <button
              type="button"
              className={`${GHOST_BUTTON} text-[var(--red)]`}
              disabled={deleteBlocked || deleting || model.bundled === true}
              title={
                model.bundled
                  ? `${model.name} ships with the Studio (defaults/models), so it cannot be deleted here. Remove it from the bundle instead.`
                  : deleteBlocked
                    ? 'Unload the model before deleting it — the runtime holds the file open.'
                    : `Delete ${model.name} from ~/.lofiaistudio/models/${model.modality}/`
              }
              onClick={() => onDelete(model)}
            >
              <Trash2 size={14} /> {deleting ? 'Deleting…' : 'Delete model'}
            </button>
          ) : (
            <span className="text-[11.5px] text-[var(--text-3)]">
              {runtimeLabel(model.runtime)} owns this model's files, so Studio only lists it.
            </span>
          )}
        </div>
      </div>
    </aside>
  );
}
