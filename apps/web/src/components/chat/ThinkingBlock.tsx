import { useState } from 'react';
import { Brain, ChevronDown, Loader2 } from 'lucide-react';

/**
 * The collapsible thinking panel.
 *
 * Collapsed while a reply streams — the summary shows "Thinking…" with a spinner — and the
 * user opens the dropdown to follow the chain of thought instead of it disappearing.
 */
export function ThinkingBlock({ thinking, streaming }: { thinking: string; streaming: boolean }) {
  const [open, setOpen] = useState(false);
  const showLabel = streaming && !open;

  return (
    <div className="mb-1.5 mt-1.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)]/70">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="flex w-full cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11.5px] font-semibold text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
      >
        {showLabel ? <Loader2 size={12} className="animate-spin text-[var(--accent)]" /> : <Brain size={12} />}
        {showLabel ? 'Thinking…' : 'Thinking'}
        <ChevronDown size={12} className={`ml-auto transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="border-t border-[var(--border-c)] px-2.5 py-2 text-[12px] leading-relaxed text-[var(--text-2)] whitespace-pre-wrap break-words">
          {thinking}
        </div>
      )}
    </div>
  );
}
