import { useCallback, useEffect, useMemo, useState } from 'react';
import { SubTab } from '@/components/ui/field';
import { Settings, Download, FileText, MessageSquare, Plus, Users, Search } from 'lucide-react';
import { GroupChatPanel } from './GroupChatPanel';
import { ConversationSearch } from './ConversationSearch';
import { useChatStore } from '@/stores/chatStore';
import type { TextPanelTab } from './types';
import { TextChatTab } from './parts/TextChatTab';
import { TextParamsPanel } from './parts/TextParamsPanel';
import { TextHistoryTab } from './parts/TextHistoryTab';
import { TextTemplatesTab } from './parts/TextTemplatesTab';

/**
 * Text panel root. Owns only the panel-level flags (tab, params, search,
 * templates overlay) and the setup effects; the chat composer, history, and
 * params live in the stores / their own parts.
 */
export function TextPanel() {
  const [tab, setTab] = useState<TextPanelTab>('chat');
  const [showParams, setShowParams] = useState(false);
  const [showSearch, setShowSearch] = useState(false);

  const sessions = useChatStore((s) => s.sessions);
  const currentSessionId = useChatStore((s) => s.currentSessionId);
  const sessionCount = useChatStore((s) => Object.keys(s.sessions).length);
  const templateCount = useChatStore((s) => s.templates.length);
  const createSession = useChatStore((s) => s.createSession);
  const setCurrentSession = useChatStore((s) => s.setCurrentSession);
  const systemPrompt = useChatStore((s) => s.systemPrompt);
  const contextDocs = useChatStore((s) => s.contextDocs);
  const serverLoaded = useChatStore((s) => s.serverLoaded);
  const hydrateFromServer = useChatStore((s) => s.hydrateFromServer);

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

  // Cmd/Ctrl+K shortcut to open search
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setShowSearch((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  // ── Header actions ──────────────────────────────────────────────────

  const handleNewChat = useCallback(() => {
    void createSession();
    setTab('chat');
  }, [createSession]);

  const handleSearchNavigate = useCallback(
    (sessionId: string) => {
      setCurrentSession(sessionId);
      setTab('chat');
      setShowSearch(false);
    },
    [setCurrentSession],
  );

  const exportConversation = useCallback(
    (format: 'txt' | 'md') => {
      const systemStr = systemPrompt ? `System: ${systemPrompt}\n\n` : '';
      const contextHeader =
        contextDocs.length > 0 ? `Context Documents: ${contextDocs.map((d) => d.name).join(', ')}\n\n` : '';
      const messagesStr = messages
        .map((m) => {
          const role = m.role.charAt(0).toUpperCase() + m.role.slice(1);
          return `${role}: ${m.content}`;
        })
        .join('\n\n');
      const exportContent = `${contextHeader}${systemStr}${messagesStr}`;
      const blob = new Blob([exportContent], { type: format === 'md' ? 'text/markdown' : 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `conversation-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    },
    [messages, systemPrompt, contextDocs],
  );

  const openChat = useCallback(() => setTab('chat'), []);

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <div className="mb-[22px] flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">Text</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            AI chat platform with voice, memory, agent integration, and multi-agent group conversations.
          </p>
        </div>{' '}
        <div className="flex shrink-0 items-center gap-2">
          {tab === 'chat' && currentSessionId && (
            <>
              <button
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
                onClick={() => setShowSearch(true)}
                title="Search (Cmd+K)"
              >
                <Search size={14} />
              </button>
              <button
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                onClick={handleNewChat}
                title="New Chat"
              >
                <Plus size={14} />
              </button>
            </>
          )}
          {tab === 'history' && (
            <button
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
              onClick={handleNewChat}
            >
              <Plus size={14} />
              New Chat
            </button>
          )}
          {tab === 'chat' && currentSessionId && (
            <>
              {messages.length > 0 && (
                <button
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
                  onClick={() => exportConversation('md')}
                >
                  <Download size={14} />
                  Export
                </button>
              )}
              <button
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
                onClick={() => setShowParams(!showParams)}
              >
                <Settings size={14} />
                Parameters
              </button>
            </>
          )}
        </div>
      </div>

      <div className="mb-5 flex gap-0.5 border-b border-[var(--border-c)]">
        <SubTab active={tab === 'chat'} onClick={() => setTab('chat')}>
          <MessageSquare size={13} />
          Chat
        </SubTab>
        <SubTab active={tab === 'group'} onClick={() => setTab('group')}>
          <Users size={13} />
          Group Chat
        </SubTab>
        <SubTab active={tab === 'history'} onClick={() => setTab('history')}>
          History <span className="count">{sessionCount}</span>
        </SubTab>
        <SubTab active={tab === 'templates'} onClick={() => setTab('templates')}>
          <FileText size={13} />
          Templates <span className="count">{templateCount}</span>
        </SubTab>
      </div>

      {tab === 'chat' && (
        <div className={`grid gap-3.5 ${showParams ? 'grid-cols-[1fr_280px]' : ''}`}>
          <TextChatTab />
          {showParams && <TextParamsPanel />}
        </div>
      )}

      {tab === 'group' && <GroupChatPanel />}

      {tab === 'history' && <TextHistoryTab onOpenChat={openChat} />}

      {tab === 'templates' && <TextTemplatesTab onOpenChat={openChat} />}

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
