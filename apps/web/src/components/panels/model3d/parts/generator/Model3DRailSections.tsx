import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { useModel3DStore } from '@/stores/model3dStore';
import {
  MESH_THRESHOLDS,
  OCTREE_RESOLUTIONS,
  randomSeed,
  TEXTURE_RESOLUTIONS,
  FORMAT_OPTIONS,
} from '../../model3dParamsHelpers';
import type { Model3DFormat } from '../../types';

/**
 * The parameter rail's three lower groups — Output, Mesh (advanced) and Seed.
 *
 * They share this module because each is a handful of fields over the same store
 * slice; keeping them beside the rail (rather than inside it) is what lets the
 * rail itself stay readable. The section styling is exported so all of the rail's
 * `<details>` groups look identical.
 */
export const SUMMARY =
  'flex cursor-pointer list-none items-center gap-2 text-[13px] font-bold text-[var(--text-0)] [&::-webkit-details-marker]:hidden';
export const SECTION = 'border-b border-[var(--border-c)] py-3';
const GHOST_BUTTON =
  'inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-1 text-xs font-semibold text-[var(--text-0)] transition-colors';

/** Output format, texture bake resolution and batch size. */
export function OutputSection() {
  const params = useModel3DStore((s) => s.params);
  const setParams = useModel3DStore((s) => s.setParams);

  return (
    <details className={SECTION} open>
      <summary className={SUMMARY}>Output</summary>
      <div className="mt-3 flex flex-col gap-3.5">
        <Field label="Format" hint="The runtime writes this file; the panel does not convert between formats.">
          <Select
            value={params.format ?? 'glb'}
            onChange={(event) => setParams({ format: event.target.value as Model3DFormat })}
          >
            {FORMAT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Texture resolution">
          <Select
            value={params.textureResolution ?? 1024}
            onChange={(event) => setParams({ textureResolution: Number(event.target.value) })}
          >
            {TEXTURE_RESOLUTIONS.map((value) => (
              <option key={value} value={value}>
                {value}px
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Batch size" hint="Meshes per pass — each one is a separate file.">
          <Input
            type="number"
            min={1}
            max={8}
            value={params.batchSize ?? 1}
            onChange={(event) => setParams({ batchSize: Math.max(1, Math.min(8, Number(event.target.value) || 1)) })}
          />
        </Field>
      </div>
    </details>
  );
}

/** Hunyuan3D's mesh knobs, which only its own graph reads. */
export function MeshSection() {
  const params = useModel3DStore((s) => s.params);
  const setParams = useModel3DStore((s) => s.setParams);

  return (
    <details className={SECTION}>
      <summary className={SUMMARY}>Mesh (advanced)</summary>
      <div className="mt-3 flex flex-col gap-3.5">
        <Field label="Octree resolution" hint="Hunyuan3D workflows · mesh density">
          <Select
            value={params.octreeResolution ?? 256}
            onChange={(event) => setParams({ octreeResolution: Number(event.target.value) })}
          >
            {OCTREE_RESOLUTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Mesh threshold" hint="VoxelToMesh iso-surface · higher = tighter">
          <Select
            value={params.meshThreshold ?? 0.6}
            onChange={(event) => setParams({ meshThreshold: Number(event.target.value) })}
          >
            {MESH_THRESHOLDS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </details>
  );
}

/** The seed, with the 🎲 that every generator panel offers. */
export function SeedSection() {
  const params = useModel3DStore((s) => s.params);
  const setParams = useModel3DStore((s) => s.setParams);

  return (
    <details className={SECTION} open>
      <summary className={SUMMARY}>Seed</summary>
      <div className="mt-3 flex items-end gap-1.5">
        <Field label="Seed" hint="Blank = random each time">
          <Input
            type="number"
            value={params.seed ?? ''}
            placeholder="Random"
            onChange={(event) =>
              setParams({ seed: event.target.value === '' ? undefined : Number(event.target.value) })
            }
          />
        </Field>
        <button
          type="button"
          className={`${GHOST_BUTTON} mb-1.5`}
          title="Roll a random seed"
          aria-label="Roll a random seed"
          onClick={() => setParams({ seed: randomSeed() })}
        >
          🎲
        </button>
      </div>
    </details>
  );
}
