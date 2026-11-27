import { useState } from 'react';
import { Download, RotateCcw, Save, Trash2, X } from 'lucide-react';
import { useModel3DStore, type GeneratedModel3D } from '@/stores/model3dStore';
import type { Model3DActions } from '../../hooks/useModel3DActions';
import { describeModel } from '../../model3dParamsHelpers';

const ACTION =
  'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors disabled:cursor-not-allowed disabled:opacity-50';

/**
 * The metadata and actions for the model currently in the viewport.
 *
 * The mock has no details panel because its viewport is the only place a model
 * lives; here it carries what the old History tab's detail card did (prompt, the
 * recorded generation metadata, star, download, delete) plus Save to Storage, so
 * the capabilities survive the redesign without a modal.
 *
 * Every value is what the run recorded: the mode comes from `usedReference`
 * rather than whatever is attached to the composer now, and a model opened from
 * Storage says so instead of inventing a checkpoint.
 */
export function Model3DDetailsPanel({ model, actions }: { model: GeneratedModel3D | null; actions: Model3DActions }) {
  const isStarred = useModel3DStore((s) => s.isStarred);
  const toggleStar = useModel3DStore((s) => s.toggleStar);
  const getTags = useModel3DStore((s) => s.getTags);
  const addTag = useModel3DStore((s) => s.addTag);
  const removeTag = useModel3DStore((s) => s.removeTag);
  const [tagInput, setTagInput] = useState('');

  if (!model) return null;
  const starred = isStarred(model.id);
  const tags = getTags(model.id);
  const params = model.params;

  const row = (label: string, value: string) => (
    <>
      <dt className="text-[var(--text-2)]">{label}</dt>
      <dd className="text-right text-[var(--text-1)]">{value}</dd>
    </>
  );

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-[200px] flex-1">
          <p className="text-[13px] text-[var(--text-1)]">{model.prompt || 'No prompt recorded'}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-3)] px-2 py-0.5 text-[10.5px] text-[var(--text-2)]"
              >
                {tag}
                <button
                  type="button"
                  aria-label={`Remove tag ${tag}`}
                  onClick={() => removeTag(model.id, tag)}
                  className="cursor-pointer text-[var(--text-3)] hover:text-[var(--red)]"
                >
                  <X size={9} />
                </button>
              </span>
            ))}
            <input
              value={tagInput}
              onChange={(event) => setTagInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                if (tagInput.trim()) addTag(model.id, tagInput.trim());
                setTagInput('');
              }}
              placeholder="Add tag…"
              aria-label="Add tag"
              className="h-6 w-24 rounded border border-[var(--border-c)] bg-[var(--bg-2)] px-1.5 text-[11px] outline-none focus:border-[var(--accent)]"
            />
            <button
              type="button"
              onClick={() => {
                if (tagInput.trim()) addTag(model.id, tagInput.trim());
                setTagInput('');
              }}
              className="cursor-pointer rounded px-1.5 py-0.5 text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--bg-3)]"
            >
              Add
            </button>
          </div>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12.5px]">
            {row('Model', model.modelId)}
            {row('Output', describeModel(model))}
            {row('Mode', model.usedReference ? 'image-to-3D' : 'text-to-3D')}
            {params.textureResolution !== undefined && row('Texture', `${params.textureResolution}px`)}
            {params.octreeResolution !== undefined && row('Octree', String(params.octreeResolution))}
            {params.meshThreshold !== undefined && row('Threshold', String(params.meshThreshold))}
            {row('Created', model.timestamp.toLocaleString())}
          </dl>
        </div>

        <div className="grid w-full max-w-[260px] gap-1.5">
          <button
            type="button"
            className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff]"
            onClick={() => actions.reuseSettings(model)}
          >
            <RotateCcw size={13} />
            Reuse settings
          </button>
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" className={ACTION} onClick={() => actions.makeVariation(model)}>
              Variation
            </button>
            <button
              type="button"
              aria-pressed={starred}
              className={`${ACTION} ${starred ? 'border-[var(--accent)] text-[var(--accent)]' : ''}`}
              onClick={() => toggleStar(model.id)}
            >
              {starred ? 'Starred' : 'Star'}
            </button>
            <button type="button" className={ACTION} onClick={() => actions.download(model)}>
              <Download size={13} />
              Download
            </button>
            <button
              type="button"
              className={ACTION}
              disabled={actions.savingToStorage || !actions.canSaveToStorage}
              title={
                actions.canSaveToStorage
                  ? 'Copy this mesh into a Storage source'
                  : 'No storage source is configured — add one in Storage first'
              }
              onClick={() => actions.saveToStorage(model)}
            >
              <Save size={13} />
              {actions.savingToStorage ? 'Saving…' : 'To Storage'}
            </button>
          </div>
          <button type="button" className={`${ACTION} text-[var(--red)]`} onClick={() => actions.remove(model)}>
            <Trash2 size={13} />
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}
