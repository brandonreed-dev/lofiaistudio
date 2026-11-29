import { TextParamsPanel } from './TextParamsPanel';

interface ChatParamsDrawerProps {
  onClose: () => void;
}

/**
 * The parameters drawer from the mock: a right-hand overlay over the chat.
 *
 * The aside only positions the pane — the shared {@link TextParamsPanel} owns
 * the single bordered card, its icon + Parameters heading, the close button and
 * the Save Template footer. Wrapping that card in a second shell (the old
 * `ModelParamsDrawer`) produced two "Parameters" headings and two borders.
 */
export function ChatParamsDrawer({ onClose }: ChatParamsDrawerProps) {
  return (
    <aside
      aria-label="Parameters"
      className="absolute inset-y-0 right-0 z-20 w-[320px] overflow-y-auto bg-[var(--bg-0)] p-3 shadow-[-8px_0_24px_rgba(0,0,0,0.2)]"
    >
      <TextParamsPanel onClose={onClose} />
    </aside>
  );
}
