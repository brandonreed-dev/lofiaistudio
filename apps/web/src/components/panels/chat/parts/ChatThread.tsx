import { useCallback, useEffect, useMemo, useRef, type ChangeEvent } from 'react';
import { FileText, Settings } from 'lucide-react';
import type { Agent, ChatMessage as ChatMessageType } from '@lofiaistudio/shared';
import { useCollection } from '@/lib/queries/collections';
import { ChatMessage } from '@/components/chat/ChatMessage';
import { ChatInput } from '@/components/chat/ChatInput';
import { useChatStore } from '@/stores/chatStore';
import { useModelStore } from '@/stores';
import { useChatStream } from '../hooks/useChatStream';
import { sessionTitle } from '../chatSessionHelpers';

interface ChatThreadProps {
  /** Opens the parameters drawer (the header's model chip + gear). */
  onOpenParams: () => void;
  /** Switches the panel to the Templates tab (the composer's Template button). */
  onOpenTemplates: () => void;
}

/**
 * The chat tab's centre column: the session header, the message thread, and the
 * composer. Owns the composer/action wiring and the auto-scroll; all state comes
 * from the stores plus the {@link useChatStream} controller.
 */
export function ChatThread({ onOpenParams, onOpenTemplates }: ChatThreadProps) {
  const sessions = useChatStore((s) => s.sessions);
  const currentSessionId = useChatStore((s) => s.currentSessionId);
  const sessionMeta = useChatStore((s) => s.sessionMeta);
  const messages = useMemo(
    () => (currentSessionId ? sessions[currentSessionId] || [] : []),
    [sessions, currentSessionId],
  );
  const input = useChatStore((s) => s.input);
  const setInput = useChatStore((s) => s.setInput);
  const replyToId = useChatStore((s) => s.replyToId);
  const setReplyToId = useChatStore((s) => s.setReplyToId);
  const contextDocs = useChatStore((s) => s.contextDocs);
  const addContextDoc = useChatStore((s) => s.addContextDoc);
  const removeContextDoc = useChatStore((s) => s.removeContextDoc);
  const streamingContent = useChatStore((s) => s.streamingContent);
  const editMessage = useChatStore((s) => s.editMessage);
  const removeMessage = useChatStore((s) => s.removeMessage);
  const addReaction = useChatStore((s) => s.addReaction);
  const removeReaction = useChatStore((s) => s.removeReaction);
  const createSession = useChatStore((s) => s.createSession);
  const branchSession = useChatStore((s) => s.branchSession);
  const sttModel = useChatStore((s) => s.sttModel);
  const ttsModel = useChatStore((s) => s.ttsModel);
  const selectedTextModel = useModelStore((s) => s.selectedModel.text);
  const selectedProvider = useModelStore((s) => s.selectedProvider.text);
  const { data: agents = [] } = useCollection('agents');
  const { isGenerating, loadingModel, submit, retry } = useChatStream();

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [sessions, streamingContent]);

  const currentSession = currentSessionId ? sessionMeta[currentSessionId] : undefined;
  const title = currentSession ? sessionTitle(currentSession, messages) : 'New Chat';

  const handleReply = useCallback((messageId: string) => setReplyToId(messageId), [setReplyToId]);

  const handleEdit = useCallback(
    (messageId: string, newContent: string) => {
      if (currentSessionId) editMessage(currentSessionId, messageId, newContent);
    },
    [currentSessionId, editMessage],
  );

  const handleDelete = useCallback(
    (messageId: string) => {
      if (currentSessionId) removeMessage(currentSessionId, messageId);
    },
    [currentSessionId, removeMessage],
  );

  const handleReact = useCallback(
    (messageId: string, emoji: string) => {
      if (!currentSessionId) return;
      const message = messages.find((m) => m.id === messageId);
      const hasReacted = message?.reactions?.[emoji]?.includes('self');
      if (hasReacted) removeReaction(currentSessionId, messageId, emoji);
      else addReaction(currentSessionId, messageId, emoji);
    },
    [currentSessionId, messages, addReaction, removeReaction],
  );

  const handleBranch = useCallback(
    (messageId: string) => {
      if (currentSessionId) void branchSession(currentSessionId, messageId);
    },
    [currentSessionId, branchSession],
  );

  // `/clear` starts a fresh session (the previous one and its messages stay on
  // the server, exactly like the "New chat" header action).
  const handleClearConversation = useCallback(() => {
    void createSession();
    setInput('');
  }, [createSession, setInput]);

  // Voice transcripts are appended to the composer inside ChatInput (the
  // component that owns the input value).
  const handleVoiceTranscription = useCallback(() => {}, []);

  const handleAgentMention = useCallback((_agent: Agent) => {}, []);

  const handleFileUpload = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (!files) return;
      for (const file of Array.from(files)) {
        const extension = file.name.split('.').pop()?.toLowerCase();
        if (extension === 'txt' || extension === 'md') {
          const content = await file.text();
          addContextDoc({ id: crypto.randomUUID(), name: file.name, content, type: extension as 'txt' | 'md' });
        } else if (extension === 'pdf') {
          addContextDoc({
            id: crypto.randomUUID(),
            name: file.name,
            content: `[PDF file: ${file.name} - Content extraction requires server-side processing]`,
            type: 'pdf',
          });
        }
      }
      if (e.target) e.target.value = '';
    },
    [addContextDoc],
  );

  return (
    <div className="flex min-h-0 flex-col">
      {/* Thread header: title, count, and the model chip that opens Parameters. */}
      <div className="flex shrink-0 items-center gap-2.5 border-b border-[var(--border-c)] px-4 py-2.5">
        <b className="truncate text-[15px] font-semibold">{title}</b>
        <span className="shrink-0 text-xs text-[var(--text-3)]">
          {messages.length} message{messages.length !== 1 ? 's' : ''}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          onClick={onOpenParams}
          title="Chat parameters"
          aria-label={`Chat parameters — ${selectedTextModel || 'no model selected'}`}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--accent)]/15 px-2.5 py-1 text-xs font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)]/25"
        >
          <span className="h-[7px] w-[7px] rounded-full bg-green-500" />
          {selectedTextModel || 'No model'}
          {selectedProvider ? ` · ${selectedProvider}` : ''}
          <Settings size={12} />
        </button>
      </div>

      {loadingModel && (
        <div className="border-b border-[var(--border-c)] bg-[var(--bg-2)] px-4 py-1.5 text-xs text-[var(--text-2)]">
          Loading {loadingModel.name}… first load can take a minute or more.
        </div>
      )}

      {/* Messages */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5 px-5 py-7">
          {messages.length === 0 && (
            <div className="mt-[8vh] text-center text-[var(--text-2)]">
              <h2 className="mb-1.5 text-[26px] font-bold text-[var(--text-0)]">What are we working on?</h2>
              <p className="text-[13.5px]">Everything stays on this machine.</p>
            </div>
          )}

          {messages.map((message: ChatMessageType, idx: number) => (
            <ChatMessage
              key={message.id}
              message={message}
              isGenerating={isGenerating}
              streamingContent={streamingContent}
              isLast={idx === messages.length - 1}
              onReply={handleReply}
              onEdit={handleEdit}
              onDelete={handleDelete}
              onReact={handleReact}
              onRetry={retry}
              onBranch={handleBranch}
              ttsModelId={ttsModel}
            />
          ))}

          {replyToId && (
            <div className="flex items-center gap-2 rounded-lg bg-[var(--bg-3)] px-3 py-1.5 text-xs text-[var(--text-2)]">
              <span>Replying to message…</span>
              <button
                type="button"
                aria-label="Cancel reply"
                className="ml-auto flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)]"
                onClick={() => setReplyToId(null)}
              >
                ✕
              </button>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Context documents */}
      {contextDocs.length > 0 && (
        <div className="mx-auto w-full max-w-[760px] px-5 pt-2">
          <div className="flex flex-wrap gap-1.5 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-2">
            {contextDocs.map((doc) => (
              <div
                key={doc.id}
                className="flex items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-[3px] text-xs"
              >
                <FileText size={12} />
                <span className="max-w-[100px] truncate">{doc.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${doc.name}`}
                  className="flex h-4 w-4 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)]"
                  onClick={() => removeContextDoc(doc.id)}
                >
                  <span className="text-[10px]">✕</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Composer */}
      <div className="mx-auto w-full max-w-[760px] px-5 pb-4 pt-3">
        <ChatInput
          value={input}
          onChange={setInput}
          onSubmit={submit}
          onClearConversation={handleClearConversation}
          onFileUpload={(files: FileList) => {
            const event = { target: { files } } as unknown as ChangeEvent<HTMLInputElement>;
            void handleFileUpload(event);
          }}
          onVoiceTranscription={handleVoiceTranscription}
          isGenerating={isGenerating}
          placeholder="Message your local model… (@ to bring in an agent)"
          agents={agents}
          onAgentMention={handleAgentMention}
          onOpenTemplates={onOpenTemplates}
          sttModelId={sttModel}
        />
      </div>
    </div>
  );
}
