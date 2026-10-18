import { Download, RotateCcw, Star } from 'lucide-react';
import { useModel3DStore, type GeneratedModel3D } from '@/stores/model3dStore';
import type { Model3DActions } from '../../hooks/useModel3DActions';
import { describeModel } from '../../model3dParamsHelpers';
import { Model3DThumb } from './Model3DThumb';

interface Model3DCardProps {
  model: GeneratedModel3D;
  actions: Model3DActions;
  /** Optional line under the tile (the history grid's prompt). */
  caption?: string;
}

const OVERLAY_BUTTON =
  'pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-md bg-black/45 px-2 py-1 text-[11.5px] font-semibold text-white backdrop-blur-sm transition-colors hover:bg-black/65';

/**
 * One model tile, shared by the generator's strip and the history grid so the two
 * cannot drift apart. It owns nothing: the star comes from the store, the actions
 * come from `useModel3DActions`, and the preview is the shared `Model3DThumb`.
 *
 * Clicking the tile opens the model in the generator's viewport — the mock's
 * behaviour, and the only place a WebGL viewer lives — so the tile's primary
 * action is a real button rather than a clickable `<div>`.
 */
export function Model3DCard({ model, actions, caption }: Model3DCardProps) {
  const isStarred = useModel3DStore((s) => s.isStarred);
  const toggleStar = useModel3DStore((s) => s.toggleStar);
  // The same model the viewport shows: an explicit selection, else the newest.
  const activeModelId = useModel3DStore((s) => s.selectedModel?.id ?? s.models[0]?.id ?? null);
  const starred = isStarred(model.id);
  const isActive = activeModelId === model.id;

  return (
    <figure className="group m-0 min-w-0">
      <div
        className={`relative aspect-square overflow-hidden rounded-[10px] border bg-[var(--bg-3)] ${
          isActive ? 'border-[var(--accent)]' : 'border-[var(--border-c)]'
        }`}
      >
        <button
          type="button"
          className="block h-full w-full cursor-pointer"
          onClick={() => actions.openInViewport(model)}
          aria-label={`Open model: ${model.prompt || 'untitled'}`}
        >
          <Model3DThumb model={model} className="h-full w-full" />
        </button>

        <button
          type="button"
          onClick={() => toggleStar(model.id)}
          aria-pressed={starred}
          aria-label={starred ? 'Remove from favourites' : 'Add to favourites'}
          title={starred ? 'Remove from favourites' : 'Add to favourites'}
          className={`absolute right-1.5 top-1.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-md bg-black/45 text-white transition-opacity focus-visible:opacity-100 ${
            starred ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          <Star size={14} fill={starred ? 'currentColor' : 'none'} />
        </button>

        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-1 bg-gradient-to-t from-black/75 to-transparent p-1.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <button type="button" className={OVERLAY_BUTTON} onClick={() => actions.reuseSettings(model)}>
            <RotateCcw size={11} />
            Reuse
          </button>
          <button type="button" className={OVERLAY_BUTTON} onClick={() => actions.makeVariation(model)}>
            Variation
          </button>
          <button
            type="button"
            className={OVERLAY_BUTTON}
            onClick={() => actions.download(model)}
            title="Download"
            aria-label={`Download model: ${model.prompt || 'untitled'}`}
          >
            <Download size={11} />
          </button>
        </div>
      </div>
      <figcaption className="mt-1 truncate text-[11.5px] text-[var(--text-2)]" title={caption ?? describeModel(model)}>
        {caption ?? describeModel(model)}
      </figcaption>
    </figure>
  );
}
