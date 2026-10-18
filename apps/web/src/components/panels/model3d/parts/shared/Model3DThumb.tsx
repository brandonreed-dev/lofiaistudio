import { Box } from 'lucide-react';
import { useModel3DStore, type GeneratedModel3D } from '@/stores/model3dStore';
import { formatLabel } from '../../model3dParamsHelpers';

/**
 * A model's preview tile: the snapshot the viewport captured for it, or a neutral
 * format-badged placeholder when it has never been rendered in this session.
 *
 * A live `<model-viewer>` per tile would mean a WebGL context per tile — the
 * browser caps those at roughly sixteen and every one of them runs a render loop
 * — so the strip and the history grid share this instead. Nothing here is
 * synthesised: either the model has been seen and we have its real frame, or we
 * show that we do not have one.
 */
export function Model3DThumb({ model, className = '' }: { model: GeneratedModel3D; className?: string }) {
  const thumbnail = useModel3DStore((s) => s.thumbnails[model.id]);

  if (thumbnail) {
    return (
      <div
        className={`bg-[var(--bg-3)] bg-cover bg-center ${className}`}
        style={{ backgroundImage: `url(${thumbnail})` }}
        role="img"
        aria-label={`${model.prompt || 'Generated model'} preview`}
      />
    );
  }

  return (
    <div
      className={`flex flex-col items-center justify-center gap-1 bg-[var(--bg-3)] text-[var(--text-2)] ${className}`}
      aria-hidden="true"
    >
      <Box size={22} />
      <span className="text-[10.5px] font-semibold">{formatLabel(model.params.format)}</span>
    </div>
  );
}
