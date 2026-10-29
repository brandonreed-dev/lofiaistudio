import type { Model } from '@lofiaistudio/shared';
import { cn } from '@/lib/utils';
import { formatBytes } from '@/components/ui/feedback';
import { isBuiltinRuntime, modelKey, modelQuantization, modelSizeBytes, runtimeLabel } from '../../modelPanelHelpers';
import { ModelIcon, ModelModalityChip, ModelStatusChip } from '../shared/ModelBadges';

interface ModelTableProps {
  models: Model[];
  /** `${runtime}:${id}` of the model the drawer is showing, if any. */
  selectedKey: string | null;
  onOpen: (model: Model) => void;
}

const HEAD = 'px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-2)]';
const CELL = 'px-4 py-2.5 align-middle';

/**
 * The Installed list as a real table.
 *
 * The model's name is the control that selects it and opens the details drawer —
 * deliberately not the whole row, so nothing interactive nests inside a clickable
 * row (the panel convention's accessibility rule). Load state is a read-only chip
 * here; load/unload lives in the drawer.
 */
export function ModelTable({ models, selectedKey, onOpen }: ModelTableProps) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">
          Installed models: name, modality, runtime, size, quantization and load state.
        </caption>
        <thead>
          <tr className="border-b border-[var(--border-c)] bg-[var(--bg-2)]">
            <th scope="col" className={`${HEAD} w-12`}>
              <span className="sr-only">Modality</span>
            </th>
            <th scope="col" className={HEAD}>
              Model
            </th>
            <th scope="col" className={HEAD}>
              Type
            </th>
            <th scope="col" className={HEAD}>
              Runtime
            </th>
            <th scope="col" className={HEAD}>
              Size
            </th>
            <th scope="col" className={HEAD}>
              Quant
            </th>
            <th scope="col" className={`${HEAD} text-right`}>
              Status
            </th>
          </tr>
        </thead>
        <tbody>
          {models.map((model) => {
            const key = modelKey(model);
            const selected = key === selectedKey;
            const size = modelSizeBytes(model);
            return (
              <tr
                key={key}
                className={cn(
                  'border-b border-[var(--border-c)] transition-colors last:border-0 hover:bg-[var(--bg-2)]',
                  selected && 'bg-[var(--bg-2)]',
                )}
              >
                <td className={CELL}>
                  <ModelIcon modality={model.modality} />
                </td>
                <td className={`${CELL} max-w-[420px]`}>
                  <button
                    type="button"
                    className="w-full cursor-pointer text-left"
                    aria-current={selected ? 'true' : undefined}
                    onClick={() => onOpen(model)}
                  >
                    <span className="block truncate text-[13.5px] font-semibold">{model.name}</span>
                    {/* Ollama's id *is* its display name, so the second line would
                        only repeat the first. */}
                    {model.id !== model.name && (
                      <span className="block truncate text-[11.5px] text-[var(--text-2)]">{model.id}</span>
                    )}
                    {/* Where the weights come from: the bundle is read-only, so the
                        drawer will not offer to delete one. */}
                    {model.bundled && (
                      <span className="mt-0.5 inline-block rounded-full bg-[var(--bg-3)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-2)]">
                        Bundled with Studio
                      </span>
                    )}
                  </button>
                </td>
                <td className={CELL}>
                  <ModelModalityChip modality={model.modality} />
                </td>
                <td className={`${CELL} text-[12.5px] text-[var(--text-1)]`}>
                  {runtimeLabel(model.runtime)}
                  {isBuiltinRuntime(model.runtime) && <span className="text-[var(--text-3)]"> · built-in</span>}
                </td>
                <td className={`${CELL} whitespace-nowrap text-[12.5px] text-[var(--text-1)]`}>
                  {size === undefined ? '—' : formatBytes(size)}
                </td>
                <td className={`${CELL} whitespace-nowrap text-[12.5px] text-[var(--text-1)]`}>
                  {modelQuantization(model) ?? '—'}
                </td>
                <td className={`${CELL} text-right`}>
                  <ModelStatusChip status={model.status} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
