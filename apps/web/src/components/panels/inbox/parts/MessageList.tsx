import { useEffect, useMemo } from 'react';
import type { InboxMessage } from '@lofiaistudio/shared';
import { useInboxStore } from '@/stores/inboxStore';
import { LoadingState } from '@/components/ui/feedback';
import { useScopedAccounts } from '../hooks/useScopedAccounts';
import {
  LIST_TAB_META,
  LIST_TAB_ORDER,
  SMART_VIEW_META,
  filterByListTab,
  filterBySmartView,
  filterMessages,
  formatListTime,
  rowSummary,
  smartViewForMessage,
} from '../inboxHelpers';

interface MessageListProps {
  selectedMessageId: string | null;
  onSelect: (message: InboxMessage) => void;
}

/**
 * The message column: All/Unread/Priority tabs, then the newest-first list
 * for the current account, folder and smart view. Opening a row marks it read.
 */
export function MessageList({ selectedMessageId, onSelect }: MessageListProps) {
  const messages = useInboxStore((state) => state.messages);
  const selectedAccountId = useInboxStore((state) => state.selectedAccountId);
  const folder = useInboxStore((state) => state.folder);
  const smartView = useInboxStore((state) => state.smartView);
  const listTab = useInboxStore((state) => state.listTab);
  const setListTab = useInboxStore((state) => state.setListTab);
  const searchQuery = useInboxStore((state) => state.searchQuery);
  const isLoading = useInboxStore((state) => state.isLoading);
  const aiTags = useInboxStore((state) => state.aiTags);
  const aiSummaries = useInboxStore((state) => state.aiSummaries);
  const loadMessages = useInboxStore((state) => state.loadMessages);
  const { ids: accountIds, hiddenByScope, label } = useScopedAccounts();

  useEffect(() => {
    void loadMessages();
  }, [selectedAccountId, folder, loadMessages]);

  const visible = useMemo(() => {
    const loaded = selectedAccountId ? (messages[selectedAccountId] ?? []) : (messages['all'] ?? []);
    // A message has no project of its own — it inherits its mailbox's, so this is the same filter the
    // rail applies, from the same hook.
    const inScope = loaded.filter((message) => accountIds.has(message.accountId));
    const scoped = filterBySmartView(inScope, smartView, aiTags);
    return filterByListTab(filterMessages(scoped, searchQuery), listTab, aiTags);
  }, [accountIds, aiTags, listTab, messages, searchQuery, selectedAccountId, smartView]);

  return (
    <div
      className="flex min-h-0 flex-col rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors"
      data-testid="message-list"
    >
      <div
        className="flex items-center gap-1 border-b border-[var(--border-c)] px-3 py-2"
        role="group"
        aria-label="Message filter"
        data-testid="list-tabs"
      >
        {LIST_TAB_ORDER.map((tab) => (
          <button
            key={tab}
            onClick={() => setListTab(tab)}
            aria-pressed={listTab === tab}
            className={`cursor-pointer rounded-full px-3 py-[5px] text-[13px] font-medium transition-colors ${
              listTab === tab ? 'bg-[var(--text-0)] text-[var(--bg-1)]' : 'text-[var(--text-3)] hover:bg-[var(--bg-3)]'
            }`}
          >
            {LIST_TAB_META[tab].label}
          </button>
        ))}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {isLoading ? (
          <LoadingState />
        ) : visible.length === 0 ? (
          <div className="p-12 text-center text-[var(--text-3)]">
            {hiddenByScope ? (
              <div className="text-sm">
                No messages in {label} — no mailbox here belongs to it. Switch the scope, or connect a mailbox while it
                is selected.
              </div>
            ) : (
              <div className="text-sm">Nothing here. You’re all caught up ✨</div>
            )}
          </div>
        ) : (
          visible.map((message) => {
            const view = smartViewForMessage(message, aiTags[message.id]);
            const viewMeta = view ? SMART_VIEW_META[view] : null;
            const selected = selectedMessageId === message.id;
            return (
              <button
                key={message.id}
                type="button"
                onClick={() => onSelect(message)}
                aria-current={selected}
                className={`relative block w-full cursor-pointer border-b border-[var(--border-c)] py-3 pl-6 pr-3.5 text-left transition-colors last:border-b-0 hover:bg-[var(--bg-2)]${
                  selected ? ' bg-[var(--bg-2)]' : ''
                }`}
              >
                {!message.read && (
                  <span
                    aria-hidden
                    className="absolute left-2.5 top-[22px] h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                  />
                )}
                <div className="flex items-center gap-2">
                  <span
                    className={`min-w-0 flex-1 truncate text-[13.5px] ${message.read ? 'font-medium' : 'font-bold'}`}
                  >
                    {message.from}
                  </span>
                  <span className="shrink-0 text-xs text-[var(--text-3)]">{formatListTime(message.createdAt)}</span>
                </div>
                <div className="mt-px truncate text-[13px] text-[var(--text-1)]">{message.subject}</div>
                <div className="mt-0.5 line-clamp-2 text-[12.5px] text-[var(--text-3)]">
                  {viewMeta && (
                    <span
                      className={`mr-1.5 inline-block rounded-full px-[7px] py-px align-middle text-[11px] font-semibold ${
                        view === 'needs-reply'
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                          : view === 'bills'
                            ? 'bg-green-500/15 text-green-600 dark:text-green-400'
                            : 'bg-[var(--accent)]/15 text-[var(--accent)]'
                      }`}
                    >
                      {viewMeta.shortLabel}
                    </span>
                  )}
                  {rowSummary(message, aiSummaries[message.id])}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
