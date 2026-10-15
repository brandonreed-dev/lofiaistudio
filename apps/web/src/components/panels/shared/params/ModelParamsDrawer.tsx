import { X } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * The right-hand model + parameters overlay, shared by the Chat, Inbox and
 * Calendar panels. The panel that renders it owns the open flag, so this part
 * only needs a label and the close callback.
 */
export function ModelParamsDrawer({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <aside
      aria-label={label}
      className="absolute inset-y-0 right-0 z-20 w-[320px] overflow-y-auto border-l border-[var(--border-c)] bg-[var(--bg-1)] p-4 shadow-[-8px_0_24px_rgba(0,0,0,0.2)]"
    >
      <div className="mb-3 flex items-center">
        <h3 className="text-sm font-semibold">{label}</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close parameters"
          title="Close parameters"
          className="ml-auto flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)]"
        >
          <X size={16} />
        </button>
      </div>
      {children}
    </aside>
  );
}
