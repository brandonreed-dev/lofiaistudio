import { useEffect } from 'react';
import { useChatStore } from '@/stores/chatStore';
import { useAssistantStore } from '@/stores/assistantStore';
import { ASSISTANT_SESSION_NAME, ASSISTANT_SESSION_TAG } from '../assistantCatalog';

/**
 * Resolves the conversation the dock talks into.
 *
 * The assistant's thread is a **real `ChatSession`** (decision D1 in the sprint plan), so this hook
 * does what the Chat panel's setup effect does — hydrate once — and then guarantees the dock's own
 * session exists:
 *
 * - no session yet → create one, tagged `assistant`;
 * - a session that was deleted from Chat while the dock was closed → create a fresh one rather than
 *   rendering an empty thread against an id the server no longer has;
 * - a hydrated session → use it as-is, so reopening the dock resumes where it left off.
 *
 * It never selects the session in `chatStore`, which is what keeps the Chat panel showing whatever
 * the user left it on.
 */
export function useAssistantSession(): string | null {
  const sessionId = useAssistantStore((s) => s.sessionId);
  const setSessionId = useAssistantStore((s) => s.setSessionId);
  const serverLoaded = useChatStore((s) => s.serverLoaded);
  const hydrateFromServer = useChatStore((s) => s.hydrateFromServer);

  useEffect(() => {
    if (!serverLoaded) void hydrateFromServer();
  }, [serverLoaded, hydrateFromServer]);

  useEffect(() => {
    if (!serverLoaded) return;
    const state = useChatStore.getState();
    // A session exists as soon as it is in `sessionMeta`; `sessions[id]` only holds *loaded
    // messages*, so using it as the existence check created a brand-new Assistant thread on every
    // reload/restart (the previous session was hydrated without its messages yet).
    if (sessionId && state.sessionMeta[sessionId]) return;
    // The dock had a conversation and it is gone (deleted in the Chat panel): forget the id so the
    // thread cannot render against a session the server no longer serves.
    if (sessionId && !state.sessionMeta[sessionId]) setSessionId(null);
    void state
      .createSession({ name: ASSISTANT_SESSION_NAME, tags: [ASSISTANT_SESSION_TAG] })
      .then((created) => setSessionId(created));
  }, [serverLoaded, sessionId, setSessionId]);

  return sessionId;
}
