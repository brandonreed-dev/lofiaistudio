import { Box, Grid3X3, Move3d, RotateCcw } from 'lucide-react';

/**
 * The viewport's floating toolbar. Only controls the viewer can actually honour
 * are offered:
 *
 * - **Spin** — `auto-rotate`.
 * - **Shadows** — `shadow-intensity` (the mock's "Grid"; model-viewer has no
 *   ground-grid helper, so grounding the model with its contact shadow is the
 *   closest real equivalent).
 * - **Clay** — a reversible material override through the scene-graph API.
 * - **Reset** — re-frames the camera on its default orbit.
 *
 * The mock's "Wireframe" is absent because nothing in model-viewer exposes
 * `wireframe`; a button that did nothing would be worse than no button.
 */
export interface ViewportFlags {
  spin: boolean;
  clay: boolean;
  shadows: boolean;
}

/** Shared so the viewport and its toolbar cannot disagree about the defaults. */
export const DEFAULT_VIEWPORT_FLAGS: ViewportFlags = { spin: true, clay: false, shadows: true };

interface Model3DViewportToolbarProps {
  flags: ViewportFlags;
  onToggle: (key: keyof ViewportFlags) => void;
  onReset: () => void;
}

const TOOL =
  'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-transparent px-2 py-1 text-[12.5px] text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)]';
const TOOL_ON = 'bg-[var(--accent)]/12 font-semibold text-[var(--accent)]';

export function Model3DViewportToolbar({ flags, onToggle, onReset }: Model3DViewportToolbarProps) {
  return (
    <div className="absolute left-2.5 top-2.5 z-[2] flex gap-1 rounded-[11px] border border-[var(--border-c)] bg-[var(--bg-1)] p-[3px]">
      <button
        type="button"
        aria-pressed={flags.spin}
        className={`${TOOL} ${flags.spin ? TOOL_ON : ''}`}
        onClick={() => onToggle('spin')}
      >
        <RotateCcw size={12} />
        Spin
      </button>
      <button
        type="button"
        aria-pressed={flags.shadows}
        className={`${TOOL} ${flags.shadows ? TOOL_ON : ''}`}
        onClick={() => onToggle('shadows')}
        title="Contact shadow (model-viewer has no ground grid)"
      >
        <Grid3X3 size={12} />
        Shadows
      </button>
      <button
        type="button"
        aria-pressed={flags.clay}
        className={`${TOOL} ${flags.clay ? TOOL_ON : ''}`}
        onClick={() => onToggle('clay')}
        title="Neutral clay material override — the original materials come back when switched off"
      >
        <Box size={12} />
        Clay
      </button>
      <button type="button" className={TOOL} onClick={onReset} title="Reset the camera">
        <Move3d size={12} />
        Reset
      </button>
    </div>
  );
}
