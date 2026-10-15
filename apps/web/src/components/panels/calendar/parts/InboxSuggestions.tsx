import { Sparkles } from 'lucide-react';
import type { InboxSuggestion } from '../types';

/**
 * "From your inbox · AI" cards.
 *
 * The suggestions are derived from mail the inbox AI has already read (see
 * `suggestionsFromInbox`) — nothing is invented, so an empty list is shown
 * honestly rather than filled with placeholder rows.
 */
export function InboxSuggestions({
  suggestions,
  onAdd,
  onDismiss,
}: {
  suggestions: InboxSuggestion[];
  onAdd: (suggestion: InboxSuggestion) => void;
  onDismiss: (id: string) => void;
}) {
  if (!suggestions.length) {
    return <p className="text-[12px] text-[var(--text-2)]">No new suggestions.</p>;
  }

  return (
    <div className="flex flex-col gap-2">
      {suggestions.map((suggestion) => (
        <div key={suggestion.id} className="rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-2.5">
          <b className="block text-[13px] font-semibold text-[var(--text-0)]">{suggestion.title}</b>
          <div className="mt-0.5 flex items-center gap-1 text-[12px] text-[var(--text-2)]">
            <Sparkles size={11} /> {suggestion.meta}
          </div>
          <div className="mt-2 flex gap-1.5">
            <button
              type="button"
              className="cursor-pointer rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 py-[3px] text-[12px] font-semibold text-white transition-colors hover:bg-[#8c6cff]"
              onClick={() => onAdd(suggestion)}
            >
              Add to calendar
            </button>
            <button
              type="button"
              className="cursor-pointer rounded-md px-2.5 py-[3px] text-[12px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
              onClick={() => onDismiss(suggestion.id)}
            >
              Dismiss
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
