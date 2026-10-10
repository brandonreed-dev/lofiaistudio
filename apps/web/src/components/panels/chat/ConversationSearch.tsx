import { useState, useEffect, useCallback } from 'react';
import { Search } from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import { searchChatMessages, type ChatSearchResult } from '@/lib/services/chatService';

interface ConversationSearchProps {
  onClose: () => void;
  onNavigate: (sessionId: string, messageId: string) => void;
  /** Needed for the "Current session" scope; falls back to all sessions. */
  currentSessionId?: string | null;
}

export function ConversationSearch({ onClose, onNavigate, currentSessionId }: ConversationSearchProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ChatSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [scope, setScope] = useState<'all' | 'current'>('all');

  const performSearch = useCallback(
    async (q: string) => {
      if (!q.trim()) {
        setResults([]);
        return;
      }
      setLoading(true);
      try {
        // Server contract: `sessionId` narrows the search to one session.
        setResults(
          await searchChatMessages(q, {
            // `null` is the contract's "no scope" value; `undefined` would not be
            // assignable to `sessionId?: string | null` under the strict flag.
            sessionId: scope === 'current' ? (currentSessionId ?? null) : null,
            limit: 50,
          }),
        );
      } catch (err) {
        console.error('Search failed:', err);
      } finally {
        setLoading(false);
      }
    },
    [scope, currentSessionId],
  );

  useEffect(() => {
    const timer = setTimeout(() => performSearch(query), 300);
    return () => clearTimeout(timer);
  }, [query, performSearch]);

  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/40" />
        <Dialog.Content className="fixed left-1/2 top-[15vh] z-[100] flex max-h-[70vh] w-[560px] -translate-x-1/2 flex-col rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <Dialog.Title className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
              <Search size={14} />
              Search Conversations
            </Dialog.Title>
            <Dialog.Description className="sr-only">
              Search message history, then pick a result to jump to it.
            </Dialog.Description>
            <div className="flex items-center gap-1.5">
              <select
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-1.5 py-0.5 text-[11px] text-[var(--text-0)] outline-none transition-colors"
                aria-label="Search scope"
                value={scope}
                onChange={(e) => setScope(e.target.value as 'all' | 'current')}
              >
                <option value="all">All sessions</option>
                <option value="current">Current session</option>
              </select>
              <Dialog.Close asChild>
                <button className="relative flex h-[22px] w-[22px] cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)]">
                  ✕
                </button>
              </Dialog.Close>
            </div>
          </div>
          <div className="border-b border-[var(--border-c)] px-3 py-2">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              aria-label="Search messages"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search messages... (type to search)"
              autoFocus
            />
          </div>
          <div className="flex-1 overflow-y-auto p-1">
            {loading && <div className="p-4 text-center text-xs text-[var(--text-2)]">Searching...</div>}
            {!loading && results.length === 0 && query && (
              <div className="p-6 text-center text-xs text-[var(--text-2)]">No messages found</div>
            )}
            {results.map((r) => (
              <div
                key={r.id}
                className="my-0.5 flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 transition-colors hover:bg-[var(--bg-2)]"
                onClick={() => onNavigate(r.sessionId, r.id)}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <span
                      style={{
                        display: 'inline-block',
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        background: r.role === 'user' ? 'var(--accent)' : 'var(--bg-3)',
                        marginRight: 6,
                        verticalAlign: 'middle',
                      }}
                    />
                    {r.role === 'user' ? 'You' : 'Assistant'}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] leading-[1.4] text-[var(--text-2)]">{r.content}</div>
                  <div className="mt-0.5 text-[10px] text-[var(--text-3)]">
                    {new Date(r.timestamp).toLocaleString()}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="border-t border-[var(--border-c)] px-3 py-1.5 text-center text-[11px] text-[var(--text-3)]">
            Press Esc to close • Click a result to jump to it
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
