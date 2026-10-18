import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';

/** `1:42`, so a multi-minute render is legible at a glance. */
function clock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/**
 * The placeholder shown while a render is in flight.
 *
 * `POST /api/video/*` answers in a single response with no progress channel, so
 * there is no step to report: this shows an indeterminate spinner and the real
 * elapsed time rather than a progress bar and a step counter the runtime never
 * sent. The clock is kept because a Wan render is measured in minutes.
 */
export function VideoGeneratingTile({
  width,
  height,
  frames,
}: {
  width?: number;
  height?: number;
  /** How many frames this run asked for. */
  frames?: number;
}) {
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
      className="flex flex-col items-center justify-center gap-2 rounded-[10px] border border-dashed border-[var(--accent)] bg-[var(--accent)]/10 p-3 text-center text-[var(--accent)]"
      style={{ aspectRatio: `${width ?? 16} / ${height ?? 9}` }}
    >
      <Loader2 size={20} className="animate-spin" />
      <span className="text-xs font-semibold">Rendering…</span>
      <span className="text-[11px] text-[var(--text-2)]">
        {clock(elapsed)}
        {frames ? ` · ${frames} frames` : ''}
      </span>
      <span className="text-[10.5px] text-[var(--text-3)]">This runtime reports no step progress.</span>
    </div>
  );
}
