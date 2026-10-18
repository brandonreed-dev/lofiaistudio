import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';

/**
 * The placeholder shown while a render is in flight.
 *
 * `POST /api/image/*` answers in a single response with no progress channel, so
 * there is no step to report: this shows an indeterminate spinner and the real
 * elapsed time rather than a progress bar and a step counter the runtime never
 * sent.
 */
export function ImageGeneratingTile({
  width,
  height,
  total = 1,
}: {
  width?: number;
  height?: number;
  /** How many images this run asked for (`batchSize`). */
  total?: number;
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
      style={{ aspectRatio: `${width ?? 1} / ${height ?? 1}` }}
    >
      <Loader2 size={20} className="animate-spin" />
      <span className="text-xs font-semibold">Generating…</span>
      <span className="text-[11px] text-[var(--text-2)]">
        {elapsed}s{total > 1 ? ` · ${total} images` : ''}
      </span>
      <span className="text-[10.5px] text-[var(--text-3)]">This runtime reports no step progress.</span>
    </div>
  );
}
