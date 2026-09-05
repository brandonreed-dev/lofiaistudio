import type { TextHistoryTabProps } from '../types.js';
import { useChatStore, useOrchestrationStore } from '@/stores';
import { MessageSquare } from 'lucide-react';
import { ChatFolderManager } from '../ChatFolderManager.js';

export function TextHistoryTab({
  sessions, currentSessionId, setCurrentSession, setTab,
  sessionEntries, sessionCount,
  showFolderManager, setShowFolderManager,
  editingSessionId, setEditingSessionId, editSessionName, setEditSessionName,
  handleStartRename, handleSaveRename, handleBranchSession, handleSelectSession, refreshHistory,
}: TextHistoryTabProps) {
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
          <button className="orch-btn xs" onClick={async () => {
            const { sessions } = useChatStore.getState();
            const blob = new Blob([JSON.stringify({ sessions }, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `conversations-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
          }}>
            Export JSON
          </button>
          <label className="orch-btn xs" style={{ cursor: 'pointer' }}>
            Import JSON
            <input type="file" accept=".json" style={{ display: 'none' }} onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const text = await file.text();
              try {
                const data = JSON.parse(text);
                if (data.sessions && Array.isArray(data.sessions)) {
                  for (const s of data.sessions) {
                    await fetch('/api/chat/sessions', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ id: s.id, name: s.name, modelId: s.modelId, createdAt: s.createdAt, updatedAt: s.updatedAt }),
                    });
                  }
                  useChatStore.getState().hydrateFromServer();
                }
              } catch { useOrchestrationStore.getState().pushToast('Invalid JSON file'); }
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
      )}
      <div className="orch-history-card">
        {sessionEntries.length === 0 && (
          <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>
            No chat sessions yet. Start a new chat to begin.
          </div>
        )}
        {sessionEntries.map(([sessionId, sessionMessages]: [string, any[]]) => {
          const firstMsg = sessionMessages[0];
          const preview = firstMsg
            ? firstMsg.content.slice(0, 80) + (firstMsg.content.length > 80 ? '...' : '')
            : 'Empty session';
          const msgCount = sessionMessages.length;
          const isCurrent = sessionId === currentSessionId;
          const lastMsg = sessionMessages[sessionMessages.length - 1];
          const lastTime = lastMsg?.timestamp;
          const timeStr = lastTime ? new Date(lastTime).toLocaleDateString() : '';
          const isEditing = editingSessionId === sessionId;

          return (
            <div
              className={`orch-row${isCurrent ? ' active' : ''}`}
              key={sessionId}
              style={{ cursor: 'pointer' }}
              onClick={() => {
                if (isEditing) return;
                const current = sessions[sessionId];
                const branchOf = (current as any)?.branchParentId;
                if (branchOf && branchOf !== sessionId) {
                  setCurrentSession(branchOf);
                } else {
                  setCurrentSession(sessionId);
                }
                setTab('chat');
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