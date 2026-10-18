import { formatBytes } from '@/components/ui/feedback';
import type { GeneratedModel3D } from '@/stores/model3dStore';
import { useModel3DGeometry } from '../../hooks/useModel3DGeometry';
import { formatLabel } from '../../model3dParamsHelpers';
import { formatCount } from '../../model3dStats';

/**
 * The viewport's statistics chips.
 *
 * Every value is measured, never estimated: the format and seed are what the run
 * recorded, the vertex/triangle counts come from the glTF JSON chunk
 * (`useModel3DGeometry`) and the size from a `HEAD` on the media URL. A format
 * with no readable index (OBJ, PLY, splat) simply omits those two chips — the mock
 * draws them from its synthetic geometry, which this panel does not have.
 */
export function Model3DStats({ model }: { model: GeneratedModel3D }) {
  const { stats, bytes } = useModel3DGeometry(model);

  const chip = 'rounded-lg border border-[var(--border-c)] bg-[var(--bg-1)] px-2 py-0.5 text-xs text-[var(--text-2)]';

  return (
    <div className="pointer-events-none absolute bottom-2.5 left-3 z-[2] flex flex-wrap gap-1.5">
      <span className={chip}>{formatLabel(model.params.format)}</span>
      {stats && (
        <>
          <span className={chip}>{formatCount(stats.vertices)} verts</span>
          <span className={chip}>{formatCount(stats.triangles)} faces</span>
        </>
      )}
      {bytes !== null && <span className={chip}>{formatBytes(bytes)}</span>}
      {model.seed !== undefined && <span className={chip}>seed {model.seed}</span>}
    </div>
  );
}
