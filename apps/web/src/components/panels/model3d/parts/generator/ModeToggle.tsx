import { Box, Sparkles } from 'lucide-react';
import { useModel3DStore } from '@/stores/model3dStore';

/** Text-to-3D / image-to-3D mode toggle. Mode state lives in the store. */
export function ModeToggle() {
  const mode = useModel3DStore((s) => s.mode);
  const setMode = useModel3DStore((s) => s.setMode);

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors px-3.5 py-2.5">
      <div className="flex gap-0.5 rounded-lg bg-[var(--bg-3)] p-0.5">
        <button
          className={
            mode === 'text-to-3d'
              ? 'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--accent)] px-2.5 text-[12.5px] font-semibold text-white transition-colors'
              : 'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]'
          }
          onClick={() => setMode('text-to-3d')}
        >
          <Sparkles size={14} />
          Text to 3D
        </button>
        <button
          className={
            mode === 'image-to-3d'
              ? 'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--accent)] px-2.5 text-[12.5px] font-semibold text-white transition-colors'
              : 'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]'
          }
          onClick={() => setMode('image-to-3d')}
        >
          <Box size={14} />
          Image to 3D
        </button>
      </div>
    </div>
  );
}
