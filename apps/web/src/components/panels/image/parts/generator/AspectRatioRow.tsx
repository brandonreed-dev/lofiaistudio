import { ASPECT_RATIO_PRESETS } from '@/stores/imageStore';
import { useImageStore } from '@/stores/imageStore';

/** Aspect-ratio preset buttons bound to the width/height params. */
export function AspectRatioRow() {
  const params = useImageStore((s) => s.params);
  const setParams = useImageStore((s) => s.setParams);

  return (
    <div className="orch-card" style={{ padding: '8px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 500 }}>Aspect Ratio:</span>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {ASPECT_RATIO_PRESETS.map((preset) => {
            const isActive = params.width === preset.width && params.height === preset.height;
            return (
              <button
                key={preset.label}
                className={`orch-btn xs${isActive ? '' : ' ghost'}`}
                onClick={() => setParams({ width: preset.width, height: preset.height })}
                title={`${preset.width}x${preset.height}`}
                style={isActive ? { background: 'var(--accent)', color: '#fff' } : undefined}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
