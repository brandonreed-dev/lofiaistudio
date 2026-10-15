import { X } from 'lucide-react';
import { TextParamsPanel } from './TextParamsPanel';

interface ChatParamsDrawerProps {
  onClose: () => void;
}

/**
 * The parameters drawer from the mock: a right-hand overlay over the chat that
 * wraps the existing {@link TextParamsPanel}. The panel owns the open flag, so
 * this part only needs the close callback.
 */
export function ChatParamsDrawer({ onClose }: ChatParamsDrawerProps) {
  return (
    <aside
      aria-label="Chat parameters"
      className="absolute inset-y-0 right-0 z-20 w-[320px] overflow-y-auto border-l border-[var(--border-c)] bg-[var(--bg-1)] p-4 shadow-[-8px_0_24px_rgba(0,0,0,0.2)]"
    >
      <div className="mb-3 flex items-center">
        <h3 className="text-sm font-semibold">Parameters</h3>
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
      <TextParamsPanel />
    </aside>
  );
}
