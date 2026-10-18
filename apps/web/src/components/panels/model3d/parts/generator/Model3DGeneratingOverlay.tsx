import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';

/** `1:42`, so a multi-minute render is legible at a glance. */
function clock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/**
 * The overlay shown while a 3D run is in flight.
 *
 * `POST /api/3d/*` answers in a single response with no progress channel, so
 * there is no step to report: this shows an indeterminate spinner and the real
 * elapsed time rather than the mock's progress bar and step counter. The clock is
 * kept because a Hunyuan/Trellis render is measured in minutes.
 */
export function Model3DGeneratingOverlay({ modelName }: { modelName?: string }) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      className="absolute inset-0 z-[3] flex flex-col items-center justify-center gap-2.5 bg-black/60 p-5 text-center text-white"
    >
      <Loader2 size={24} className="animate-spin" />
      <span className="text-[15px] font-semibold">Building the mesh…</span>
      <span className="text-xs text-white/70">
        {clock(elapsed)}
        {modelName ? ` · ${modelName}` : ''}
      </span>
      <span className="text-[10.5px] text-white/50">This runtime reports no step progress.</span>
    </div>
  );
}
