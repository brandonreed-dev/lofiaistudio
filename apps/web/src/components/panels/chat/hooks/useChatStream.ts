import { useCallback, useEffect, useRef } from 'react';
import type { ChatMessage as ChatMessageType, ToolCallInfo } from '@lofiaistudio/shared';
import { defined, newId } from '@lofiaistudio/shared';
import { useCollection } from '@/lib/queries/collections';
import { useModels } from '@/lib/queries/models';
import { useChatStore } from '@/stores/chatStore';
import { useModelStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { openChatStream } from '@/lib/services/chatService';
import { applyToolEvent, buildContextString } from '@/components/chat/chatHelpers';
import { priorMessagesForMemory } from './chatMemory';

/**
 * Who is answering, when the caller has already decided.
 *
 * Structural rather than the full `Agent` record, so the hook needs no agent lookup of its own — the
 * Chat panel resolves `@mentions` and the assistant dock resolves its header selection, and both hand
 * over the same five fields the transcript needs.
 */
export interface ChatStreamAgent {
  id: string;
  name: string;
  avatarImageUrl?: string;
  colorA: string;
  colorB: string;
}

export interface ChatStreamOptions {
  /**
   * The session to stream into. Defaults to `chatStore.currentSessionId`.
   *
   * The assistant dock passes its own session so opening it never swaps the conversation the Chat
   * panel is showing — one controller, two callers.
   */
  sessionId?: string | null;
  /**
   * The agent that answers, when the surface picked one explicitly (the dock's header).
   *
   * When absent the hook falls back to the panel's behaviour: an `@mention` in the prompt selects the
   * agent.
   */
  agent?: ChatStreamAgent | null;
  /**
   * Clear `chatStore.input` after sending. The panel's composer reads that field, so it clears; the
   * dock owns its own draft and must not wipe the panel's.
   */
  clearComposer?: boolean;
  /** Overrides the stored system prompt. The dock sends the selected agent's own prompt. */
  systemPrompt?: string | null;
  /**
   * A preamble prepended to the prompt for this turn, before any attached documents.
   *
   * The assistant's page context is the one caller: it is computed per turn (the page can change
   * while the dock is open) and must be omitted entirely when its toggle is off, so passing it as a
   * per-send option rather than as hook state is what keeps the switch honest.
   */
  pageContext?: string | null;
}

/**
 * The chat generation controller: submit, stop, and retry.
 *
 * Lifted out of the chat tab so the composer and the per-message "Retry" action
 * drive the exact same stream, and so the streaming/error handling is testable
 * without rendering the panel. The assistant dock calls it with its own
 * `sessionId`, which is what keeps one streaming implementation for both surfaces
 * (`docs/refactor/12-assistant-sprint.md`, decision D1).
 */
export function useChatStream(options: ChatStreamOptions = {}) {
  // Destructured so the callbacks below depend on values rather than on the object identity, which a
  // caller building `{}` inline would change on every render.
  const { sessionId: sessionOverride, agent: agentOverride, clearComposer = true, systemPrompt, pageContext } = options;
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
      const sessionId = sessionOverride ?? store.currentSessionId;
      const modelId = useModelStore.getState().selectedModel.text;
      const trimmed = promptText.trim();
      if (!sessionId || !trimmed || !modelId) return;

      const contextStr = buildContextString(store.contextDocs);
      // Page context first (it says where you are), then the attached documents, then the prompt.
      const fullPrompt = (pageContext ?? '') + contextStr + trimmed;
      // The surface that picked an agent wins; otherwise a mention in the prompt does, which is the
      // chat panel's behaviour since it has no agent picker.
      const answeringAgent = agentOverride ?? agents.find((agent) => trimmed.includes(`@${agent.name}`)) ?? null;
      // Snapshot the history *before* the new pair is appended so the payload
      // never carries the empty assistant placeholder.
      const priorMessages = store.sessions[sessionId] ?? [];
      const references = store.fileReferences;
      const images = store.imageAttachments;

      const userMessage: ChatMessageType = {
        id: newId(),
        role: 'user',
        content: trimmed,
        timestamp: new Date(),
        ...defined('replyToId', replyToId || undefined),
        ...defined('references', references.length > 0 ? references : undefined),
      };
      void store.addMessage(sessionId, userMessage);
      // The dock owns its draft, so clearing the shared composer would wipe a chat the user is
      // drafting in the panel.
      if (clearComposer) store.setInput('');
      store.setReplyToId(null);
      // The references belong to this turn; the sent message keeps them for the transcript.
      store.clearFileReferences();
      store.clearImageAttachments();
      store.setIsGenerating(true);
      store.clearStreamingContent();

      const assistantMessage: ChatMessageType = {
        id: newId(),
        role: 'assistant',
        content: '',
        timestamp: new Date(),
        ...defined('agentId', answeringAgent?.id),
        ...defined('agentName', answeringAgent?.name),
        ...defined('agentAvatarUrl', answeringAgent?.avatarImageUrl),
        ...defined(
          'agentColor',
          answeringAgent ? `linear-gradient(135deg, ${answeringAgent.colorA}, ${answeringAgent.colorB})` : undefined,
        ),
      };
      void store.addMessage(sessionId, assistantMessage, { persist: false });

      // Tool calls accumulate as their frames arrive. The live list stays local; the finished list is
      // written once, after the reply itself has been saved (a PUT for a message the server does not
      // have yet would 404).
      let toolCalls: ToolCallInfo[] = [];

      // Apply the selected memory mode to the *prior* turns; the new prompt is always appended.
      const { memory } = store;
      const chatMessages = [...priorMessagesForMemory(priorMessages, memory), { ...userMessage, content: fullPrompt }];

      streamDisposeRef.current = openChatStream(
        {
          modelId,
          // Route to the provider the user picked in the Parameters panel, so a
          // model id shared by two runtimes can't land on the wrong one.
          ...defined('provider', useModelStore.getState().selectedProvider.text ?? undefined),
          ...defined('agentId', answeringAgent?.id),
          // The session this turn belongs to. The server records it on the agent run, so the run
          // and the transcript can be joined — it was never sent before this sprint.
          ...defined('sessionId', sessionId),
          messages: chatMessages.map((m) => ({ role: m.role, content: m.content })),
          params: { ...store.parameters },
          ...defined('systemPrompt', (systemPrompt ?? store.systemPrompt) || undefined),
          ...defined('references', references.length > 0 ? references : undefined),
          ...defined('planMode', store.planMode || undefined),
          ...defined('allowChoices', store.allowChoices || undefined),
          ...defined('ragCollectionIds', store.ragCollectionIds.length > 0 ? store.ragCollectionIds : undefined),
          ...defined('images', images.length > 0 ? images : undefined),
          requestId: assistantMessage.id,
        },
        {
          onToken: (token) => useChatStore.getState().appendStreamingContent(token),
          onApprovalRequest: (request) => {
            // The run is stopped until this is answered; the card is the only way forward.
            useChatStore.getState().setPendingApproval(request);
          },
          onToolCall: (event) => {
            toolCalls = applyToolEvent(toolCalls, event);
            // A skipped call means the decision already happened somewhere else (a timeout, another
            // surface, a closed socket) — the card must not outlive it.
            if (event.status === 'skipped') useChatStore.getState().setPendingApproval(null);
            // Rendering only: the write happens once the reply is saved.
            useChatStore.getState().setToolCalls(sessionId, assistantMessage.id, toolCalls, { persist: false });
          },
          onComplete: (content) => {
            const current = useChatStore.getState();
            void current.updateMessage(sessionId, assistantMessage.id, content).then(() => {
              // `updateMessage` saves the message (POST); only then can its tool calls be attached.
              if (toolCalls.length > 0) {
                useChatStore.getState().setToolCalls(sessionId, assistantMessage.id, toolCalls);
              }
            });
            current.setPendingApproval(null);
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
            current.setPendingApproval(null);
            current.setIsGenerating(false);
            current.clearStreamingContent();
            streamDisposeRef.current = null;
          },
          onClose: () => {
            const current = useChatStore.getState();
            // A closed socket cannot answer a held call — the server skips it, so the card goes too.
            current.setPendingApproval(null);
            current.setIsGenerating(false);
            current.clearStreamingContent();
          },
        },
      );
    },
    [agents, pushToast, sessionOverride, agentOverride, clearComposer, systemPrompt, pageContext],
  );

  /**
   * Sends an explicit prompt (the assistant dock's composer owns its own draft) and clears the
   * shared composer only when the caller asked for it.
   */
  const send = useCallback(
    (promptText: string, options: { replyToId?: string | null } = {}) => {
      if (useChatStore.getState().isGenerating) return;
      runStream(promptText, options.replyToId ?? null);
    },
    [runStream],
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

  return { isGenerating, loadingModel, submit, send, stop, retry };
}
