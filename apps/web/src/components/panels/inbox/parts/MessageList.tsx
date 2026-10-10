import { Search } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import type { InboxMessage } from '@lofiaistudio/shared';
import { useInboxStore } from '@/stores/inboxStore';
import { EmptyState, LoadingState } from '@/components/ui/feedback';
import { filterMessages, messageTags, resolveProviderMeta } from '../inboxHelpers';

interface MessageListProps {
  selectedMessageId: string | null;
  onSelect: (message: InboxMessage) => void;
}

/**
 * The message column: search, then the newest-first list for the current
 * account and folder. Opening a row marks it read.
 */
export function MessageList({ selectedMessageId, onSelect }: MessageListProps) {
  const messages = useInboxStore((state) => state.messages);
  const selectedAccountId = useInboxStore((state) => state.selectedAccountId);
  const folder = useInboxStore((state) => state.folder);
  const searchQuery = useInboxStore((state) => state.searchQuery);
  const setSearchQuery = useInboxStore((state) => state.setSearchQuery);
  const isLoading = useInboxStore((state) => state.isLoading);
  const emailAccounts = useInboxStore((state) => state.emailAccounts);
  const loadMessages = useInboxStore((state) => state.loadMessages);

  useEffect(() => {
    void loadMessages();
  }, [selectedAccountId, folder, loadMessages]);

  const visible = useMemo(() => {
    const loaded = selectedAccountId ? (messages[selectedAccountId] ?? []) : (messages['all'] ?? []);
    return filterMessages(loaded, searchQuery);
  }, [messages, searchQuery, selectedAccountId]);

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
      <div className="mb-3.5 flex items-center gap-2 border-b border-[var(--border-c)] px-4 py-2">
        <Search size={14} className="mr-1.5" />
        <input
          className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
          placeholder="Search messages..."
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
        />
      </div>
      <div className="flex max-h-[min(60vh,620px)] flex-col overflow-y-auto">
        {isLoading ? (
          <LoadingState />
        ) : visible.length === 0 ? (
          <EmptyState title="No messages." />
        ) : (
          visible.map((message) => {
            const account = emailAccounts.find((candidate) => candidate.id === message.accountId);
            const meta = resolveProviderMeta(account?.provider ?? message.provider);
            const tags = messageTags(message);
            return (
              <div
                key={message.id}
                onClick={() => onSelect(message)}
                className={`flex cursor-pointer items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors hover:bg-[var(--bg-2)] last:border-b-0${selectedMessageId === message.id ? ' bg-[var(--bg-2)]' : ''}${!message.read ? ' font-semibold' : ''}`}
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)]">
                  <span
                    data-testid="provider-dot"
                    className="w-2 h-2 rounded-full"
                    style={{ background: meta.color }}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[13.5px] font-semibold">{message.from}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                    {message.subject}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-3)]">
                    {message.snippet ?? message.body}
                    <span className="float-right text-[10px] text-[var(--text-3)]">
                      {new Date(message.createdAt).toLocaleString()}
                    </span>
                  </div>
                  {tags.length > 0 && (
                    <div className="mt-1">
                      {tags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex h-4 items-center gap-1.5 rounded-full border border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] px-1.5 text-[10px] font-semibold text-[var(--blue)]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
