import type { ReactNode } from 'react';

/**
 * Floating anchored list container used by mention/command popovers.
 * Consolidated from the two near-identical popovers in ChatInput.
 *
 * The owner (the textarea) drives selection with the arrow keys and points at
 * the active row with `aria-activedescendant`, so the rows are `role="option"`
 * rather than buttons and are deliberately not tab stops.
 */
export function Popover({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <div
      id={id}
      role="listbox"
      className="absolute bottom-full left-3.5 right-3.5 z-30 mb-1 max-h-[200px] overflow-auto rounded-lg border bg-secondary shadow-[var(--shadow-lg)]"
    >
      {children}
    </div>
  );
}

/** Selectable row inside a {@link Popover}. */
export function PopoverItem({
  id,
  selected,
  onHover,
  onClick,
  children,
}: {
  id?: string;
  selected?: boolean;
  onHover?: () => void;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- The owning textarea handles ArrowUp/ArrowDown/Enter and points here with aria-activedescendant, so an option must not handle keys itself.
    <div
      id={id}
      role="option"
      aria-selected={selected}
      // Programmatically focusable but deliberately not a tab stop: focus stays in
      // the textarea, which moves aria-activedescendant over the options.
      tabIndex={-1}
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
