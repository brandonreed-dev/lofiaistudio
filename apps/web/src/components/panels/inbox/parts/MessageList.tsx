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
    const loaded = selectedAccountId ? messages[selectedAccountId] ?? [] : messages['all'] ?? [];
    return filterMessages(loaded, searchQuery);
  }, [messages, searchQuery, selectedAccountId]);

  return (
    <div className="orch-card">
      <div className="orch-filter" style={{ padding: '8px 16px', borderBottom: '1px solid var(--border-c)' }}>
        <Search size={14} style={{ marginRight: 6 }} />
        <input
          className="orch-input"
          placeholder="Search messages..."
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          style={{ flex: 1 }}
        />
      </div>
      <div className="orch-list orch-inbox-messages">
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
                className={`orch-row${selectedMessageId === message.id ? ' active' : ''}${!message.read ? ' unread' : ''}`}
              >
                <div className="orch-row-icon">
                  <span className="w-2 h-2 rounded-full" style={{ background: meta.color }} />
                </div>
                <div className="orch-row-main">
                  <div className="orch-row-title">{message.from}</div>
                  <div className="orch-row-sub">{message.subject}</div>
                  <div className="orch-row-sub" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                    {message.snippet ?? message.body}
                    <span style={{ float: 'right', fontSize: 10, color: 'var(--text-3)' }}>
                      {new Date(message.createdAt).toLocaleString()}
                    </span>
                  </div>
                  {tags.length > 0 && (
                    <div style={{ marginTop: 4 }}>
                      {tags.map((tag) => (
                        <span key={tag} className="orch-chip blue" style={{ fontSize: 10, height: '16px', padding: '0 6px' }}>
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
