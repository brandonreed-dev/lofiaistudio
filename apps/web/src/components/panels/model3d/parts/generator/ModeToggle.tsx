import { Box, Sparkles } from 'lucide-react';
import { useModel3DStore } from '@/stores/model3dStore';

/** Text-to-3D / image-to-3D mode toggle. Mode state lives in the store. */
export function ModeToggle() {
  const mode = useModel3DStore((s) => s.mode);
  const setMode = useModel3DStore((s) => s.setMode);

  return (
    <div className="orch-card" style={{ padding: '10px 14px' }}>
      <div style={{ display: 'flex', gap: 1, background: 'var(--bg-3)', borderRadius: 8, padding: 2 }}>
        <button
          className={`orch-btn sm${mode === 'text-to-3d' ? '' : ' ghost'}`}
          onClick={() => setMode('text-to-3d')}
          style={mode === 'text-to-3d' ? { background: 'var(--accent)', color: '#fff' } : undefined}
        >
          <Sparkles size={14} />Text to 3D
        </button>
        <button
          className={`orch-btn sm${mode === 'image-to-3d' ? '' : ' ghost'}`}
          onClick={() => setMode('image-to-3d')}
          style={mode === 'image-to-3d' ? { background: 'var(--accent)', color: '#fff' } : undefined}
        >
          <Box size={14} />Image to 3D
        </button>
      </div>
    </div>
  );
}
