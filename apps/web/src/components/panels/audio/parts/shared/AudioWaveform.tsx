interface AudioWaveformProps {
  /**
   * Peak amplitudes (0–1), or `null` while unknown / undecodable. `null` renders a
   * flat row rather than a plausible-looking shape — the mock's decorative bars
   * would claim a signal that was never measured.
   */
  peaks: number[] | null;
  /** Played fraction (0–1); bars before it take the accent colour. */
  progress?: number;
  /** Bars drawn in the fallback row. */
  bars?: number;
  className?: string;
}

/** Height of the flat fallback bar, as a percentage — a visible baseline. */
const FLAT = 0.12;

/**
 * The panel's waveform.
 *
 * Purely decorative: it is `aria-hidden`, and the duration text beside it carries
 * the information, so nothing here is required to understand a result.
 */
export function AudioWaveform({ peaks, progress = 0, bars = 72, className }: AudioWaveformProps) {
  const values = peaks ?? Array.from({ length: bars }, () => FLAT);
  const played = Math.round(values.length * Math.min(1, Math.max(0, progress)));

  return (
    <div className={`flex h-11 items-center gap-[2px] ${className ?? ''}`} aria-hidden="true">
      {values.map((peak, index) => (
        <i
          key={index}
          className={`min-w-[2px] flex-1 rounded-[2px] ${
            index < played ? 'bg-[var(--accent)]' : 'bg-[var(--border-c)]'
          }`}
          style={{ height: `${Math.max(6, Math.round(peak * 100))}%` }}
        />
      ))}
    </div>
  );
}
