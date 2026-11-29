import { Settings, SlidersHorizontal, X } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * Shared shell and tokens for the generation parameters rail.
 *
 * Image, Audio, Video and 3D had four near-identical copies of the same shell:
 * a rounded card, a title row, a close button and a stack of `<details>` groups.
 * The copies had already drifted (different close-button sizes, different section
 * spacing, one rail kept its save button inside a section), which made the four
 * generators feel like different products. They now share this file, and only
 * the fields themselves live in each panel.
 *
 * `ParamsPill` is the matching header control, so the button that opens the rail
 * also looks the same everywhere.
 */
export const PARAMS_SECTION = 'border-b border-[var(--border-c)] py-3 last:border-b-0';
export const PARAMS_SUMMARY =
  'flex cursor-pointer list-none items-center gap-2 text-[13px] font-bold text-[var(--text-0)] [&::-webkit-details-marker]:hidden';
export const PARAMS_RANGE = 'w-full accent-[var(--accent)]';
export const PARAMS_GHOST_BUTTON =
  'inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-1 text-xs font-semibold text-[var(--text-0)] transition-colors';
export const PARAMS_CHIP =
  'inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-1 text-[12.5px] text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]';
export const PARAMS_CHIP_ON = 'border-[var(--accent)] bg-[var(--accent)]/12 font-semibold text-[var(--accent)]';
export const PARAMS_BODY = 'flex flex-col gap-3.5 pt-3';

/** The rounded parameters card every generation panel shows beside its canvas. */
export function ParamsPanel({
  onClose,
  footer,
  children,
}: {
  /** When omitted the rail has no close button (e.g. a standalone panel preview). */
  onClose?: () => void;
  /** The save-template action, rendered below a separator like the rest of the rail. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex h-fit flex-col rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          <SlidersHorizontal size={14} />
          Parameters
        </div>
        {onClose && (
          <button
            type="button"
            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
            onClick={onClose}
            aria-label="Close parameters"
          >
            <X size={12} />
            Close
          </button>
        )}
      </div>
      <div className="flex flex-col px-4 pb-4">{children}</div>
      {footer && <div className="border-t border-[var(--border-c)] p-4">{footer}</div>}
    </div>
  );
}

/** The header pill that opens the rail. */
export function ParamsPill({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={open}
      title="Show or hide generation parameters"
      className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
      onClick={onToggle}
    >
      <Settings size={14} />
      Parameters
    </button>
  );
}
