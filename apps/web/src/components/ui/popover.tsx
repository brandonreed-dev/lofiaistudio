import type { ReactNode } from 'react';

/**
 * Floating anchored list container used by mention/command popovers.
 * Consolidated from the two near-identical popovers in ChatInput.
 */
export function Popover({ children }: { children: ReactNode }) {
  return (
    <div className="absolute bottom-full left-3.5 right-3.5 z-30 mb-1 max-h-[200px] overflow-auto rounded-lg border bg-secondary shadow-[var(--shadow-lg)]">
      {children}
    </div>
  );
}

/** Selectable row inside a {@link Popover}. */
export function PopoverItem({
  selected,
  onHover,
  onClick,
  children,
}: {
  selected?: boolean;
  onHover?: () => void;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className={`flex cursor-pointer items-center gap-3 border-b px-3 py-2 transition-colors ${
        selected ? 'bg-[var(--bg-4)]' : 'bg-transparent'
      }`}
      onMouseEnter={onHover}
      onClick={onClick}
    >
      {children}
    </div>
  );
}
