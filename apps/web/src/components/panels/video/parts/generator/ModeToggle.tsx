import { Image as ImageIcon, Sparkles } from 'lucide-react';
import { useVideoStore } from '@/stores/videoStore';

/** Text-to-video / image-to-video mode toggle. Mode state lives in the store. */
export function ModeToggle() {
  const mode = useVideoStore((s) => s.mode);
  const setMode = useVideoStore((s) => s.setMode);

  return (
    <div className="orch-card" style={{ padding: '8px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ display: 'flex', gap: 1, background: 'var(--bg-3)', borderRadius: 8, padding: 2 }}>
          <button
            className={`orch-btn sm${mode === 'text-to-video' ? '' : ' ghost'}`}
            onClick={() => setMode('text-to-video')}
            style={mode === 'text-to-video' ? { background: 'var(--accent)', color: '#fff' } : undefined}
          >
            <Sparkles size={14} />Text to Video
          </button>
          <button
            className={`orch-btn sm${mode === 'image-to-video' ? '' : ' ghost'}`}
            onClick={() => setMode('image-to-video')}
            style={mode === 'image-to-video' ? { background: 'var(--accent)', color: '#fff' } : undefined}
          >
            <ImageIcon size={14} />Image to Video
          </button>
        </div>
      </div>
    </div>
  );
}
