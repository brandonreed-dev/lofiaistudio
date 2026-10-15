import { useCallback, useEffect, useRef } from 'react';
import type { ChatMessage as ChatMessageType } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { useCollection } from '@/lib/queries/collections';
import { useModels } from '@/lib/queries/models';
import { useChatStore } from '@/stores/chatStore';
import { useModelStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { openChatStream } from '@/lib/services/chatService';
import { buildContextString } from '@/components/chat/chatHelpers';

/**
 * The chat generation controller: submit, stop, and retry.
 *
 * Lifted out of the chat tab so the composer and the per-message "Retry" action
 * drive the exact same stream, and so the streaming/error handling is testable
 * without rendering the panel.
 */
export function useChatStream() {
  const isGenerating = useChatStore((s) => s.isGenerating);
  const selectedTextModel = useModelStore((s) => s.selectedModel.text);
  const { data: textModels = [] } = useModels('text');
  const { data: agents = [] } = useCollection('agents');
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  // Dispose any in-flight chat stream on unmount so late tokens don't hit dead
  // state and sockets don't leak.
  const streamDisposeRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      streamDisposeRef.current?.();
      streamDisposeRef.current = null;
    },
    [],
  );

  const stop = useCallback(() => {
    streamDisposeRef.current?.();
    streamDisposeRef.current = null;
    useChatStore.getState().setIsGenerating(false);
    useChatStore.getState().clearStreamingContent();
  }, []);

  /**
   * Opens a stream for `promptText` against the current session. The assistant
   * reply is added as an *unpersisted* placeholder: the finished content is
   * saved once the stream completes (`updateMessage`).
   */
  const runStream = useCallback(
    (promptText: string, replyToId: string | null) => {
      const store = useChatStore.getState();
      const sessionId = store.currentSessionId;
      const modelId = useModelStore.getState().selectedModel.text;
      const trimmed = promptText.trim();
      if (!sessionId || !trimmed || !modelId) return;

      const contextStr = buildContextString(store.contextDocs);
      const fullPrompt = contextStr + trimmed;
      const mentionedAgent = agents.find((agent) => trimmed.includes(`@${agent.name}`));
      // Snapshot the history *before* the new pair is appended so the payload
      // never carries the empty assistant placeholder.
      const priorMessages = store.sessions[sessionId] ?? [];

      const userMessage: ChatMessageType = {
        id: crypto.randomUUID(),
        role: 'user',
        content: trimmed,
        timestamp: new Date(),
        ...defined('replyToId', replyToId || undefined),
      };
      void store.addMessage(sessionId, userMessage);
      store.setInput('');
      store.setReplyToId(null);
      store.setIsGenerating(true);
      store.clearStreamingContent();

      const assistantMessage: ChatMessageType = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: '',
        timestamp: new Date(),
        ...defined('agentId', mentionedAgent?.id),
        ...defined('agentName', mentionedAgent?.name),
        ...defined('agentAvatarUrl', mentionedAgent?.avatarImageUrl),
        ...defined(
          'agentColor',
          mentionedAgent ? `linear-gradient(135deg, ${mentionedAgent.colorA}, ${mentionedAgent.colorB})` : undefined,
        ),
      };
      void store.addMessage(sessionId, assistantMessage, { persist: false });

      // Apply the memory window if enabled.
      let chatMessages = [...priorMessages, { ...userMessage, content: fullPrompt }];
      const { memory } = store;
      if (memory.enabled && memory.mode === 'window' && memory.windowSize > 0) {
        chatMessages = chatMessages.slice(-memory.windowSize);
      }

      streamDisposeRef.current = openChatStream(
        {
          modelId,
          // Route to the provider the user picked in the Parameters panel, so a
          // model id shared by two runtimes can't land on the wrong one.
          ...defined('provider', useModelStore.getState().selectedProvider.text ?? undefined),
          ...defined('agentId', mentionedAgent?.id),
          messages: chatMessages.map((m) => ({ role: m.role, content: m.content })),
          params: { ...store.parameters },
          ...defined('systemPrompt', store.systemPrompt || undefined),
          requestId: assistantMessage.id,
        },
        {
          onToken: (token) => useChatStore.getState().appendStreamingContent(token),
          onComplete: (content) => {
            const current = useChatStore.getState();
            void current.updateMessage(sessionId, assistantMessage.id, content);
            current.setIsGenerating(false);
            current.clearStreamingContent();
            streamDisposeRef.current = null;
          },
          onError: (error) => {
            // Server errors carry the real reason (e.g. "Failed to load 'x' on
            // llama.cpp: …") — surface it instead of a generic toast.
            pushToast(error || 'Chat request failed');
            const current = useChatStore.getState();
            current.removeMessage(sessionId, assistantMessage.id);
            current.setIsGenerating(false);
            current.clearStreamingContent();
            streamDisposeRef.current = null;
          },
          onClose: () => {
            const current = useChatStore.getState();
            current.setIsGenerating(false);
            current.clearStreamingContent();
          },
        },
      );
    },
    [agents, pushToast],
  );

  /** Composer submit. While a stream is active the send button acts as stop. */
  const submit = useCallback(() => {
    if (useChatStore.getState().isGenerating) {
      stop();
      return;
    }
    runStream(useChatStore.getState().input, useChatStore.getState().replyToId);
  }, [runStream, stop]);

  /**
   * Re-runs generation from a user message: everything after it is dropped
   * (locally, and best-effort on the server) and the prompt is re-sent.
   */
  const retry = useCallback(
    (messageId: string) => {
      const store = useChatStore.getState();
      const sessionId = store.currentSessionId;
      if (!sessionId) return;
      const sessionMessages = store.sessions[sessionId] ?? [];
      const index = sessionMessages.findIndex((message) => message.id === messageId);
      const target = sessionMessages[index];
      if (index < 0 || !target || target.role !== 'user') return;

      if (store.isGenerating) stop();
      // Drop the message and everything after it, then re-send it. Removing the
      // target too (not just its successors) is what stops the prompt from
      // appearing twice in the re-sent history.
      for (const message of sessionMessages.slice(index)) {
        useChatStore.getState().removeMessage(sessionId, message.id);
      }
      runStream(target.content, target.replyToId ?? null);
    },
    [runStream, stop],
  );

  /**
   * First chat on a local runtime pays a model-load cost (seconds to minutes).
   * `model_status` events already patch `models.text[].status` in the store, so a
   * loading state here keeps the wait from looking like a dead stream.
   */
  const loadingModel = isGenerating
    ? textModels.find((model) => model.id === selectedTextModel && model.status === 'loading')
    : undefined;

  return { isGenerating, loadingModel, submit, stop, retry };
}
