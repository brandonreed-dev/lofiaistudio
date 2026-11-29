import { useCallback, useEffect, useMemo, useState } from 'react';
import { useChatStore } from '@/stores/chatStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { ChatPanelTab } from './types';
import { ChatHeader } from './parts/ChatHeader';
import { ChatParamsDrawer } from './parts/ChatParamsDrawer';
import { TextChatTab } from './parts/TextChatTab';
import { ChatScopeNotice } from './parts/ChatScopeNotice';
import { TextHistoryTab } from './parts/TextHistoryTab';
import { TextTemplatesTab } from './parts/TextTemplatesTab';
import { TextPromptsTab } from './parts/TextPromptsTab';
import { TextTagsTab } from './parts/TextTagsTab';
import { ChannelsTab } from './parts/channels/ChannelsTab';
import { GroupChatPanel } from './GroupChatPanel';
import { ConversationSearch } from './ConversationSearch';
import { useChatHotkeys } from './hooks/useChatHotkeys';

/**
 * Chat panel root.
 *
 * Deliberately thin (see `docs/panel-refactor-pattern.md`): the header, the
 * sidebar, the thread, the history/templates/channels tabs and the search
 * overlay each subscribe to the stores themselves. Only genuinely
 * cross-component state stays here — the active tab, the params drawer, the
 * search overlay — plus the setup effects.
 */
export function ChatPanel() {
  const [tab, setTab] = useState<ChatPanelTab>('chat');
  const [showParams, setShowParams] = useState(false);
  const [showSearch, setShowSearch] = useState(false);

  const sessions = useChatStore((s) => s.sessions);
  const currentSessionId = useChatStore((s) => s.currentSessionId);
  const createSession = useChatStore((s) => s.createSession);
  const setCurrentSession = useChatStore((s) => s.setCurrentSession);
  const systemPrompt = useChatStore((s) => s.systemPrompt);
  const contextDocs = useChatStore((s) => s.contextDocs);
  const serverLoaded = useChatStore((s) => s.serverLoaded);
  const hydrateFromServer = useChatStore((s) => s.hydrateFromServer);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const messages = useMemo(
    () => (currentSessionId ? sessions[currentSessionId] || [] : []),
    [sessions, currentSessionId],
  );

  // ── Panel setup effects ─────────────────────────────────────────────

  // Create a session if none exists — only after hydration has settled,
  // otherwise a fresh empty session is spawned before the hydrated one
  // (with its history) arrives.
  useEffect(() => {
    if (serverLoaded && !currentSessionId) {
      void createSession();
    }
  }, [serverLoaded, currentSessionId, createSession]);

  // Hydrate chat sessions from the server once on mount
  useEffect(() => {
    if (!serverLoaded) {
      void hydrateFromServer();
    }
  }, [serverLoaded, hydrateFromServer]);

  // ── Header actions ──────────────────────────────────────────────────

  const handleNewChat = useCallback(() => {
    void createSession();
    setTab('chat');
    setShowParams(false);
  }, [createSession]);

  const handleSearchNavigate = useCallback(
    (sessionId: string) => {
      setCurrentSession(sessionId);
      setTab('chat');
      setShowSearch(false);
    },
    [setCurrentSession],
  );

  const toggleSearch = useCallback(() => setShowSearch((prev) => !prev), []);
  const closeOverlays = useCallback(() => setShowSearch(false), []);

  useChatHotkeys({ onSearch: toggleSearch, onEscape: closeOverlays });

  const exportConversation = useCallback(() => {
    const systemStr = systemPrompt ? `System: ${systemPrompt}\n\n` : '';
    const contextHeader =
      contextDocs.length > 0 ? `Context Documents: ${contextDocs.map((d) => d.name).join(', ')}\n\n` : '';
    const messagesStr = messages
      .map((m) => `${m.role.charAt(0).toUpperCase() + m.role.slice(1)}: ${m.content}`)
      .join('\n\n');
    const blob = new Blob([`${contextHeader}${systemStr}${messagesStr}`], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `conversation-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }, [messages, systemPrompt, contextDocs]);

  const openChat = useCallback(() => setTab('chat'), []);
  const openHistory = useCallback(() => setTab('history'), []);
  const openPrompts = useCallback(() => setTab('prompts'), []);

  return (
    <div className="mx-auto flex h-full flex-col px-7 pb-12 pt-6">
      <ChatHeader
        tab={tab}
        onTab={setTab}
        onNewChat={handleNewChat}
        onSearch={() => setShowSearch(true)}
        onExport={exportConversation}
        canExport={messages.length > 0}
      />

      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* `P-4`: the rail filters by scope but the thread does not, so the panel says when the open
            conversation is outside it — and offers both ways out. */}
        {tab === 'chat' && <ChatScopeNotice />}
        {tab === 'chat' && (
          <TextChatTab
            onOpenParams={() => setShowParams(true)}
            onOpenHistory={openHistory}
            onOpenPrompts={openPrompts}
          />
        )}
        {tab === 'group' && <GroupChatPanel />}
        {tab === 'history' && <TextHistoryTab onOpenChat={openChat} />}
        {tab === 'templates' && <TextTemplatesTab onOpenChat={openChat} />}
        {tab === 'prompts' && <TextPromptsTab onOpenChat={openChat} />}
        {tab === 'tags' && <TextTagsTab onOpenChat={openChat} />}
        {tab === 'channels' && <ChannelsTab onFeedback={pushToast} />}
        {showParams && tab === 'chat' && <ChatParamsDrawer onClose={() => setShowParams(false)} />}
      </div>

      {showSearch && (
        <ConversationSearch
          onClose={() => setShowSearch(false)}
          onNavigate={handleSearchNavigate}
          currentSessionId={currentSessionId}
        />
      )}
    </div>
  );
}
