import { useMemo, useState } from 'react';
import { Search, Tag, X } from 'lucide-react';
import { useChatStore } from '@/stores/chatStore';
import { EmptyState } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { formatTime } from '@/lib/format';
import { collectTaggedMessages, filterTaggedMessages } from '../chatTags';
import { useProjectScope } from '../../shared/useProjectScope';

/**
 * Every message tag in one place: filter by tag or free text, then reopen the conversation
 * the message belongs to. Tags are written on the message bubble, so this tab never edits
 * content — it is a view over the same `sessions` slice the thread renders.
 */
export function TextTagsTab({ onOpenChat }: { onOpenChat: () => void }) {
  const sessions = useChatStore((s) => s.sessions);
  const sessionMeta = useChatStore((s) => s.sessionMeta);
  const setCurrentSession = useChatStore((s) => s.setCurrentSession);
  const removeTag = useChatStore((s) => s.removeTag);
  const { isVisible } = useProjectScope();
  const [query, setQuery] = useState('');
  const [activeTag, setActiveTag] = useState<string | null>(null);

  const rows = useMemo(() => {
    const all = collectTaggedMessages(sessions, sessionMeta).filter((row) => isVisible(sessionMeta[row.sessionId]));
    return filterTaggedMessages(all, query, activeTag);
  }, [sessions, sessionMeta, isVisible, query, activeTag]);

  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of collectTaggedMessages(sessions, sessionMeta)) {
      if (!isVisible(sessionMeta[row.sessionId])) continue;
      counts.set(row.tag, (counts.get(row.tag) ?? 0) + 1);
    }
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [sessions, sessionMeta, isVisible]);

  const open = (sessionId: string) => {
    setCurrentSession(sessionId);
    onOpenChat();
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[980px]">
        <h2 className="mr-auto text-[22px] font-bold tracking-[-0.015em]">Tags</h2>
        <p className="mb-4 mt-0.5 text-[13.5px] text-[var(--text-2)]">
          Search the tags on prompts and replies, then jump back into the conversation.
        </p>

        <div className="mb-3 flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              size={14}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-3)]"
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search tags or message text…"
              aria-label="Search tagged messages"
              className="pl-8"
            />
          </div>
          {(query || activeTag) && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setActiveTag(null);
              }}
              className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-[13px] font-semibold"
            >
              <X size={12} /> Clear
            </button>
          )}
        </div>

        {tagCounts.length > 0 && (
          <div className="mb-4 flex flex-wrap gap-1.5">
            {tagCounts.map(([tag, count]) => (
              <button
                key={tag}
                type="button"
                aria-pressed={activeTag === tag}
                onClick={() => setActiveTag((current) => (current === tag ? null : tag))}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[12.5px] transition-colors ${
                  activeTag === tag
                    ? 'border-[var(--accent)] bg-[var(--accent)]/12 font-semibold text-[var(--accent)]'
                    : 'border-[var(--border-c)] bg-[var(--bg-2)] text-[var(--text-2)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                }`}
              >
                #{tag} <span className="text-[10px] text-[var(--text-3)]">{count}</span>
              </button>
            ))}
          </div>
        )}

        {tagCounts.length === 0 ? (
          <EmptyState
            title="No tagged messages"
            subtitle="Add a tag from the + under any message, then it appears here for search."
          />
        ) : rows.length === 0 ? (
          <EmptyState title="No matches" subtitle="Try a different tag or search term." />
        ) : (
          <div className="flex flex-col gap-2">
            {rows.map((row) => (
              <div
                key={`${row.sessionId}:${row.message.id}:${row.tag}`}
                className="flex items-start gap-3 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-3"
              >
                <Tag size={14} className="mt-0.5 shrink-0 text-[var(--accent)]" />
                <button
                  type="button"
                  onClick={() => open(row.sessionId)}
                  className="min-w-0 flex-1 cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2 text-[11px] text-[var(--text-3)]">
                    <span className="font-semibold text-[var(--accent)]">#{row.tag}</span>
                    <span className="truncate">{row.sessionName}</span>
                    <span>·</span>
                    <span>{row.message.role === 'user' ? 'You' : 'Assistant'}</span>
                    <span className="ml-auto shrink-0">{formatTime(row.message.timestamp)}</span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[13px] text-[var(--text-1)]">{row.message.content}</p>
                </button>
                <button
                  type="button"
                  aria-label={`Remove tag ${row.tag}`}
                  title="Remove this tag"
                  onClick={() => removeTag(row.sessionId, row.message.id, row.tag)}
                  className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md text-[var(--text-3)] hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
