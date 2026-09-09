import { Image as ImageIcon, Sparkles } from 'lucide-react';
import { useImageStore } from '@/stores/imageStore';

/** Text-to-image / image-to-image mode toggle. Mode state lives in the store. */
export function ModeToggle() {
  const mode = useImageStore((s) => s.mode);
  const setMode = useImageStore((s) => s.setMode);

  return (
    <div className="orch-card" style={{ padding: '8px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ display: 'flex', gap: 1, background: 'var(--bg-3)', borderRadius: 8, padding: 2 }}>
          <button
            className={`orch-btn sm${mode === 'text-to-image' ? '' : ' ghost'}`}
            onClick={() => setMode('text-to-image')}
            style={mode === 'text-to-image' ? { background: 'var(--accent)', color: '#fff' } : undefined}
          >
            <Sparkles size={14} />Text to Image
          </button>
          <button
            className={`orch-btn sm${mode === 'image-to-image' ? '' : ' ghost'}`}
            onClick={() => setMode('image-to-image')}
            style={mode === 'image-to-image' ? { background: 'var(--accent)', color: '#fff' } : undefined}
          >
            <ImageIcon size={14} />Image to Image
          </button>
        </div>
      </div>
    </div>
  );
}
