import type { ReactNode } from 'react';

/**
 * Floating anchored list container used by mention/command popovers.
 * Consolidated from the two near-identical popovers in ChatInput.
 */
export function Popover({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        position: 'absolute', bottom: '100%', left: 14, right: 14,
        maxHeight: 200, overflow: 'auto', background: 'var(--bg-3)',
        border: '1px solid var(--border-c)', borderRadius: 8,
        boxShadow: 'var(--shadow-lg)', zIndex: 30, marginBottom: 4,
      }}
    >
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
      className="orch-row"
      style={{
        cursor: 'pointer', padding: '8px 12px',
        background: selected ? 'var(--bg-4)' : 'transparent',
      }}
      onMouseEnter={onHover}
      onClick={onClick}
    >
      {children}
    </div>
  );
}
