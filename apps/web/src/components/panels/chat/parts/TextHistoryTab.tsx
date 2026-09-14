import { useCallback, useState } from 'react';
import { useChatStore } from '@/stores/chatStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { MessageSquare } from 'lucide-react';
import { ChatFolderManager } from '../ChatFolderManager.js';
import { createChatSessionRecord, renameChatSession, saveChatMessage } from '@/lib/services/chatService';

interface TextHistoryTabProps {
  /** Switches the panel to the chat tab (the only cross-component bit). */
  onOpenChat: () => void;
}

/**
 * History tab. Owns the rename/folder/branch UI state; everything else comes
 * from the stores. The only prop is the tab switch callback.
 */
export function TextHistoryTab({ onOpenChat }: TextHistoryTabProps) {
  const sessions = useChatStore((s) => s.sessions);
  const currentSessionId = useChatStore((s) => s.currentSessionId);
  const setCurrentSession = useChatStore((s) => s.setCurrentSession);
  const hydrateFromServer = useChatStore((s) => s.hydrateFromServer);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const [showFolderManager, setShowFolderManager] = useState(false);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editSessionName, setEditSessionName] = useState('');

  const sessionEntries = Object.entries(sessions);
  const sessionCount = sessionEntries.length;

  const handleStartRename = useCallback((sessionId: string, currentName: string) => {
    setEditingSessionId(sessionId);
    setEditSessionName(currentName);
  }, []);

  const handleSaveRename = useCallback(async (sessionId: string) => {
    if (!editSessionName.trim()) return;
    try {
      await renameChatSession(sessionId, editSessionName.trim());
      setCurrentSession(sessionId);
    } catch {
      // ignore — the rename simply does not persist
    }
    setEditingSessionId(null);
    setEditSessionName('');
  }, [editSessionName, setCurrentSession]);

  const handleBranchSession = useCallback(async (sessionId: string) => {
    const sessionMessages = sessions[sessionId] || [];
    if (sessionMessages.length === 0) return;
    const branchId = crypto.randomUUID();
    const branchRoot = sessionId;
    try {
      await createChatSessionRecord({
        id: branchId,
        name: `Branch of ${sessionId.slice(0, 8)}`,
        modelId: '',
        branchParentId: sessionId,
        branchRootId: branchRoot,
      });
      for (const m of sessionMessages) {
        await saveChatMessage(branchId, {
          ...m,
          id: crypto.randomUUID(),
          timestamp: m.timestamp instanceof Date ? m.timestamp : new Date(m.timestamp),
        });
      }
    } catch {
      // ignore — branching failed; keep the current session
    }
    setCurrentSession(branchId);
    onOpenChat();
  }, [sessions, setCurrentSession, onOpenChat]);

  const handleSelectSession = useCallback((sessionId: string) => {
    setCurrentSession(sessionId);
    onOpenChat();
  }, [setCurrentSession, onOpenChat]);

  const handleExportJson = useCallback(() => {
    const blob = new Blob([JSON.stringify({ sessions }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `conversations-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [sessions]);

  const handleImportJson = useCallback(async (file: File) => {
    const text = await file.text();
    try {
      const data = JSON.parse(text);
      if (data.sessions && Array.isArray(data.sessions)) {
        for (const s of data.sessions) {
          await createChatSessionRecord({
            id: s.id,
            name: s.name,
            modelId: s.modelId,
            createdAt: s.createdAt,
            updatedAt: s.updatedAt,
          });
        }
        await hydrateFromServer();
      }
    } catch {
      pushToast('Invalid JSON file');
    }
  }, [hydrateFromServer, pushToast]);

  const refreshHistory = useCallback(() => {
    void hydrateFromServer();
  }, [hydrateFromServer]);

  return (
    <div className="orch-card">
      <div className="orch-card-header">
        <div className="orch-card-title">
          <MessageSquare size={14} />Chat History
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button className="orch-btn xs" onClick={() => setShowFolderManager((prev: boolean) => !prev)}>
            {showFolderManager ? 'Hide Folders' : 'Folders'}
          </button>
          <button className="orch-btn xs" onClick={handleExportJson}>
            Export JSON
          </button>
          <label className="orch-btn xs" style={{ cursor: 'pointer' }}>
            Import JSON
            <input type="file" accept=".json" style={{ display: 'none' }} onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleImportJson(file);
              e.target.value = '';
            }} />
          </label>
          <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
            {sessionCount} session{sessionCount !== 1 ? 's' : ''}
          </span>
        </div>
      </div>
      {showFolderManager && (
        <ChatFolderManager
          isOpen={showFolderManager}
          onClose={() => setShowFolderManager(false)}
          onRefresh={refreshHistory}
        />
      )}      <div className="orch-history-card">
        {sessionEntries.length === 0 && (
          <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>
            No chat sessions yet. Start a new chat to begin.
          </div>
        )}
        {sessionEntries.map(([sessionId, sessionMessages]: [string, { content: string; timestamp: unknown }[]]) => {
          const firstMsg = sessionMessages[0];
          const preview = firstMsg
            ? firstMsg.content.slice(0, 80) + (firstMsg.content.length > 80 ? '...' : '')
            : 'Empty session';
          const msgCount = sessionMessages.length;
          const isCurrent = sessionId === currentSessionId;
          const lastMsg = sessionMessages[sessionMessages.length - 1];
          const lastTime = lastMsg?.timestamp;
          const timeStr = lastTime ? new Date(String(lastTime)).toLocaleDateString() : '';
          const isEditing = editingSessionId === sessionId;

          return (
            <div
              className={`orch-row${isCurrent ? ' active' : ''}`}
              key={sessionId}
              style={{ cursor: 'pointer' }}
              onClick={() => {
                if (isEditing) return;
                setCurrentSession(sessionId);
                onOpenChat();
              }}
            >
              <div className="orch-row-icon">
                <MessageSquare size={14} />
              </div>
              <div className="orch-row-main">
                {isEditing ? (
                  <div style={{ display: 'flex', gap: 4, alignItems: 'center', width: '100%' }}
                       onClick={(e) => e.stopPropagation()}>
                    <input
                      className="orch-input"
                      value={editSessionName}
                      onChange={(e) => setEditSessionName(e.target.value)}
                      onBlur={() => handleSaveRename(sessionId)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveRename(sessionId);
                        if (e.key === 'Escape') { setEditingSessionId(null); setEditSessionName(''); }
                      }}
                      autoFocus
                      style={{ fontSize: 12, padding: '3px 6px', flex: 1 }}
                    />
                  </div>
                ) : (
                  <>
                    <div className="orch-row-title">
                      {sessionId.slice(0, 8)}
                      {isCurrent && <span className="orch-chip green" style={{ marginLeft: 6 }}>current</span>}
                    </div>
                    <div className="orch-row-sub">
                      {msgCount} message{msgCount !== 1 ? 's' : ''}
                      {timeStr && <span> · {timeStr}</span>}
                      {preview && <span> · {preview}</span>}
                    </div>
                  </>
                )}
              </div>
              {!isEditing && (
                <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <button
                    className="orch-btn xs"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleStartRename(sessionId, sessionId.slice(0, 8));
                    }}
                    title="Rename"
                  >
                    Rename
                  </button>
                  {msgCount > 0 && (
                    <button
                      className="orch-btn xs"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleBranchSession(sessionId);
                      }}
                      title="Branch conversation"
                    >
                      Branch
                    </button>
                  )}
                  <button
                    className="orch-btn xs"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectSession(sessionId);
                    }}
                  >
                    <MessageSquare size={12} />Resume
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
