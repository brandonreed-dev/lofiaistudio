import type { CalendarSource } from '@lofiaistudio/shared';
import { CalendarList } from './CalendarList';
import { InboxSuggestions } from './InboxSuggestions';
import { MiniMonth } from './MiniMonth';
import type { InboxSuggestion } from '../types';

/**
 * The Calendar's left rail: the mini month, the calendar list, and the
 * "From your inbox · AI" suggestions.
 *
 * A thin composition — each section owns its own reading of the store or its own
 * props, so the panel root only supplies the data that comes from queries.
 */
export function CalendarRail({
  sources,
  suggestions,
  onAddSuggestion,
  onDismissSuggestion,
  onAddAccount,
  onSync,
  syncing,
}: {
  sources: CalendarSource[];
  suggestions: InboxSuggestion[];
  onAddSuggestion: (suggestion: InboxSuggestion) => void;
  onDismissSuggestion: (id: string) => void;
  onAddAccount: () => void;
  onSync: () => void;
  syncing: boolean;
}) {
  return (
    <aside className="w-[250px] shrink-0 overflow-auto border-r border-[var(--border-c)] bg-[var(--bg-1)] p-3.5">
      <MiniMonth />

      <h4 className="mx-0.5 mb-2 mt-4 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-3)]">
        Calendars
      </h4>
      <CalendarList sources={sources} onAddAccount={onAddAccount} onSync={onSync} syncing={syncing} />

      <h4 className="mx-0.5 mb-2 mt-4 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-3)]">
        From your inbox · AI
      </h4>
      <InboxSuggestions suggestions={suggestions} onAdd={onAddSuggestion} onDismiss={onDismissSuggestion} />
    </aside>
  );
}
