import { useModel3DStore } from '@/stores/model3dStore';
import type { Model3DActions } from '../../hooks/useModel3DActions';
import { Model3DCard } from '../shared/Model3DCard';

/**
 * The strip of this session's models under the viewport — the mock's thumbnail
 * row. Each tile is the shared `Model3DCard`, so clicking one opens that model in
 * the viewport through the same action the history grid uses.
 *
 * It is hidden entirely when there is nothing to show, so an empty session is one
 * empty state rather than an empty state plus an empty row.
 */
export function Model3DStrip({ actions }: { actions: Model3DActions }) {
  const models = useModel3DStore((s) => s.models);

  if (models.length === 0) return null;

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11.5px] font-semibold text-[var(--text-2)]">This session · {models.length}</span>
      <div className="flex items-stretch gap-2 overflow-x-auto pb-1">
        {models.map((model) => (
          <div key={model.id} className="w-[84px] shrink-0">
            <Model3DCard model={model} actions={actions} caption={model.prompt || 'untitled'} />
          </div>
        ))}
      </div>
    </div>
  );
}
