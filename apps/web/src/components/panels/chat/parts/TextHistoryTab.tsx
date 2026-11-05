import { useCallback, useMemo, useState } from 'react';
import { MessageSquare, Upload } from 'lucide-react';
import { useChatStore } from '@/stores/chatStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { ChatFolderManager } from '../ChatFolderManager';
import { Input } from '@/components/ui/input';
import { createChatSessionRecord } from '@/lib/services/chatService';
import { useProjectScope } from '../../shared/useProjectScope';
import { sessionPreview, sessionTitle, sortSessionsByRecency } from '../chatSessionHelpers';

interface TextHistoryTabProps {
  /** Switches the panel back to the chat tab. */
  onOpenChat: () => void;
}

/**
 * History tab from the mock: a full-width page with Folders / Export / Import
 * actions, a search box, and a grouped list whose rows rename, branch or resume
 * on hover. Rename/branch/delete go through the store so the panel never talks
 * to a service directly.
 */
export function TextHistoryTab({ onOpenChat }: TextHistoryTabProps) {
  const sessions = useChatStore((s) => s.sessions);
  const sessionMeta = useChatStore((s) => s.sessionMeta);
  const currentSessionId = useChatStore((s) => s.currentSessionId);
  const setCurrentSession = useChatStore((s) => s.setCurrentSession);
  const hydrateFromServer = useChatStore((s) => s.hydrateFromServer);
  const renameSession = useChatStore((s) => s.renameSession);
  const deleteSession = useChatStore((s) => s.deleteSession);
  const branchSession = useChatStore((s) => s.branchSession);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const { isVisible, label, effectiveScopeId } = useProjectScope();

  const [query, setQuery] = useState('');
  const [showFolderManager, setShowFolderManager] = useState(false);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editSessionName, setEditSessionName] = useState('');

  const allSessions = useMemo(() => sortSessionsByRecency(Object.values(sessionMeta)), [sessionMeta]);

  /**
   * The sessions the scope allows.
   *
   * History is the panel's "everything" view, which is exactly why the scope has to apply here too: the
   * tab saying "search across every conversation" while the rail hides the out-of-scope ones would be
   * two different answers to the same question.
   */
  const scopedSessions = useMemo(() => allSessions.filter((session) => isVisible(session)), [allSessions, isVisible]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return scopedSessions;
    return scopedSessions.filter((session) => {
      const messages = sessions[session.id] ?? [];
      const haystack = [session.id, session.name, ...messages.map((m) => m.content)].join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }, [scopedSessions, query, sessions]);

  const handleResume = useCallback(
    (sessionId: string) => {
      setCurrentSession(sessionId);
      onOpenChat();
    },
    [setCurrentSession, onOpenChat],
  );

  const handleBranch = useCallback(
    async (sessionId: string) => {
      const branchId = await branchSession(sessionId);
      if (branchId) {
        pushToast('Branched into a new chat');
        onOpenChat();
      }
    },
    [branchSession, onOpenChat, pushToast],
  );

  const handleStartRename = useCallback((sessionId: string, currentName: string) => {
    setEditingSessionId(sessionId);
    setEditSessionName(currentName);
  }, []);

  const handleSaveRename = useCallback(
    async (sessionId: string) => {
      await renameSession(sessionId, editSessionName);
      setEditingSessionId(null);
      setEditSessionName('');
    },
    [editSessionName, renameSession],
  );

  const handleDelete = useCallback(
    async (sessionId: string) => {
      await deleteSession(sessionId);
      pushToast('Session deleted');
    },
    [deleteSession, pushToast],
  );

  const handleExportJson = useCallback(() => {
    const blob = new Blob([JSON.stringify({ sessions: allSessions }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `conversations-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [allSessions]);

  const handleImportJson = useCallback(
    async (file: File) => {
      try {
        const data = JSON.parse(await file.text()) as { sessions?: Array<Record<string, unknown>> };
        if (!data.sessions || !Array.isArray(data.sessions)) throw new Error('bad shape');
        for (const session of data.sessions) {
          await createChatSessionRecord({
            id: String(session.id),
            name: String(session.name ?? 'Imported chat'),
            modelId: String(session.modelId ?? ''),
          });
        }
        await hydrateFromServer();
      } catch {
        pushToast('Invalid JSON file');
      }
    },
    [hydrateFromServer, pushToast],
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[980px]">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-[22px] font-bold tracking-[-0.015em]">History</h2>
          <button
            type="button"
            onClick={() => setShowFolderManager((prev) => !prev)}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          >
            {showFolderManager ? 'Hide folders' : 'Folders'}
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          >
            Export JSON
          </button>
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]">
            <Upload size={13} />
            Import JSON
            <input
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImportJson(file);
                e.target.value = '';
              }}
            />
          </label>
        </div>
        <p className="mb-3 mt-0.5 text-[13.5px] text-[var(--text-2)]">
          {scopedSessions.length} session{scopedSessions.length !== 1 ? 's' : ''}
          {effectiveScopeId ? ` in ${label}` : ''} · search across every conversation, all stored locally
        </p>

        <div className="mb-3.5">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search history…"
            aria-label="Search history"
          />
        </div>

        {showFolderManager && (
          <ChatFolderManager
            isOpen={showFolderManager}
            onClose={() => setShowFolderManager(false)}
            onRefresh={() => void hydrateFromServer()}
          />
        )}

        <div
          className="overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]"
          data-testid="history-list"
        >
          {visible.length === 0 ? (
            <div className="p-8 text-center text-sm text-[var(--text-2)]">
              {allSessions.length === 0
                ? 'No chat sessions yet. Start a new chat to begin.'
                : scopedSessions.length === 0
                  ? `No conversations in ${label}. Switch to All projects, or to Internal, to see the rest.`
                  : 'No matches.'}
            </div>
          ) : (
            visible.map((session) => {
              const messages = sessions[session.id] ?? [];
              const isCurrent = session.id === currentSessionId;
              const isEditing = editingSessionId === session.id;
              return (
                <div
                  key={session.id}
                  className={`group flex items-center gap-3 border-b border-[var(--border-c)] px-3.5 py-3 transition-colors last:border-b-0 hover:bg-[var(--bg-2)]${
                    isCurrent ? ' bg-[var(--bg-2)]' : ''
                  }`}
                >
                  <MessageSquare size={16} className="shrink-0 text-[var(--text-3)]" />
                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <Input
                        className="w-full"
                        value={editSessionName}
                        onChange={(e) => setEditSessionName(e.target.value)}
                        onBlur={() => void handleSaveRename(session.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleSaveRename(session.id);
                          if (e.key === 'Escape') {
                            setEditingSessionId(null);
                            setEditSessionName('');
                          }
                        }}
                        aria-label="Session name"
                        autoFocus
                      />
                    ) : (
                      <>
                        <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                          <span className="truncate">{sessionTitle(session, messages)}</span>
                          {isCurrent && (
                            <span className="shrink-0 rounded-full bg-[var(--accent)]/15 px-2 py-px text-[11px] font-semibold text-[var(--accent)]">
                              current
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                          {session.id.slice(0, 8)} · {messages.length} message{messages.length === 1 ? '' : 's'} ·{' '}
                          {sessionPreview(session, messages)}
                        </div>
                      </>
                    )}
                  </div>
                  {!isEditing && (
                    <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <button
                        type="button"
                        onClick={() => handleStartRename(session.id, session.name)}
                        className="inline-flex h-7 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleBranch(session.id)}
                        className="inline-flex h-7 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
                      >
                        Branch
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(session.id)}
                        className="inline-flex h-7 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResume(session.id)}
                        className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2 text-xs font-semibold text-white transition-colors hover:bg-[#8c6cff]"
                      >
                        Resume
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
