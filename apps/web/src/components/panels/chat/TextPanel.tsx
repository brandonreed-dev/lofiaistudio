import { useCallback, useEffect, useMemo, useState } from 'react';
import { SubTab } from '@/components/ui/field.js';
import { Settings, Download, FileText, MessageSquare, Plus, Users, Search } from 'lucide-react';
import { GroupChatPanel } from './GroupChatPanel.js';
import { ConversationSearch } from './ConversationSearch.js';
import { useChatStore } from '@/stores/chatStore';
import { useModelStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { TextPanelTab } from './types.js';
import { TextChatTab } from './parts/TextChatTab.js';
import { TextParamsPanel } from './parts/TextParamsPanel.js';
import { TextHistoryTab } from './parts/TextHistoryTab.js';
import { TextTemplatesTab } from './parts/TextTemplatesTab.js';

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
  const fetchModels = useModelStore((s) => s.fetchModels);
  const loadCollection = useOrchestrationStore((s) => s.loadCollection);

  const messages = useMemo(
    () => (currentSessionId ? sessions[currentSessionId] || [] : []),
    [sessions, currentSessionId]
  );

  // ── Panel setup effects ─────────────────────────────────────────────

  useEffect(() => {
    void loadCollection('agents');
  }, [loadCollection]);

  useEffect(() => {
    void fetchModels('text');
  }, [fetchModels]);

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

  const handleSearchNavigate = useCallback((sessionId: string) => {
    setCurrentSession(sessionId);
    setTab('chat');
    setShowSearch(false);
  }, [setCurrentSession]);

  const exportConversation = useCallback((format: 'txt' | 'md') => {
    const systemStr = systemPrompt ? `System: ${systemPrompt}\n\n` : '';
    const contextHeader = contextDocs.length > 0
      ? `Context Documents: ${contextDocs.map((d) => d.name).join(', ')}\n\n`
      : '';
    const messagesStr = messages.map((m) => {
      const role = m.role.charAt(0).toUpperCase() + m.role.slice(1);
      return `${role}: ${m.content}`;
    }).join('\n\n');
    const exportContent = `${contextHeader}${systemStr}${messagesStr}`;
    const blob = new Blob([exportContent], { type: format === 'md' ? 'text/markdown' : 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `conversation-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  }, [messages, systemPrompt, contextDocs]);

  const openChat = useCallback(() => setTab('chat'), []);

  return (
    <div className="orch-view">
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">Text</h1>
          <p className="orch-view-subtitle">
            AI chat platform with voice, memory, agent integration, and multi-agent group conversations.
          </p>
        </div>        <div className="orch-view-actions">
          {tab === 'chat' && currentSessionId && (
            <>
              <button className="orch-btn" onClick={() => setShowSearch(true)} title="Search (Cmd+K)">
                <Search size={14} />
              </button>
              <button className="orch-btn primary" onClick={handleNewChat} title="New Chat">
                <Plus size={14} />
              </button>
            </>
          )}
          {tab === 'history' && (
            <button className="orch-btn primary" onClick={handleNewChat}>
              <Plus size={14} />New Chat
            </button>
          )}
          {tab === 'chat' && currentSessionId && (
            <>
              {messages.length > 0 && (
                <button className="orch-btn" onClick={() => exportConversation('md')}>
                  <Download size={14} />Export
                </button>
              )}
              <button className="orch-btn" onClick={() => setShowParams(!showParams)}>
                <Settings size={14} />Parameters
              </button>
            </>
          )}
        </div>
      </div>

      <div className="orch-subtabs">
        <SubTab active={tab === 'chat'} onClick={() => setTab('chat')}>
          <MessageSquare size={13} />Chat
        </SubTab>
        <SubTab active={tab === 'group'} onClick={() => setTab('group')}>
          <Users size={13} />Group Chat
        </SubTab>
        <SubTab active={tab === 'history'} onClick={() => setTab('history')}>
          History <span className="count">{sessionCount}</span>
        </SubTab>
        <SubTab active={tab === 'templates'} onClick={() => setTab('templates')}>
          <FileText size={13} />Templates <span className="count">{templateCount}</span>
        </SubTab>
      </div>

      {tab === 'chat' && (
        <div className="orch-grid" style={{ gridTemplateColumns: showParams ? '1fr 280px' : '1fr', gap: 14 }}>
          <TextChatTab />
          {showParams && <TextParamsPanel />}
        </div>
      )}

      {tab === 'group' && (
        <GroupChatPanel />
      )}

      {tab === 'history' && (
        <TextHistoryTab onOpenChat={openChat} />
      )}

      {tab === 'templates' && (
        <TextTemplatesTab onOpenChat={openChat} />
      )}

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
