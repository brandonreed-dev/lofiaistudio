import { useCallback, useState } from 'react';
import { ApiError } from '@/lib/api';
import { completeText } from '@/lib/services/textService';
import { useCodeStore } from '@/stores/codeStore';
import { useChatStore } from '@/stores/chatStore';
import { useModelStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { headerComment } from '../codeEditorHelpers';
import { buildFilePrompt, isEmptyReply, normalizeReply, quickActionById } from '../codePromptHelpers';
import { useCodeDiagnostics } from './useCodeDiagnostics';

/**
 * The right panel's assistant: a real local-model conversation about the open file.
 *
 * One-shot (`POST /api/text/complete`), like the Image panel's "Enhance" — the Chat
 * panel is the surface that streams over the WebSocket, and holding a stream open here
 * would buy nothing. The model and its sampling come from the same shared selection the
 * Chat, Inbox and Calendar panels use, so the pill in the footer changes it everywhere.
 *
 * `Fix problems` is deliberately **not** a model call when the problem is one the panel
 * can repair itself: a trailing comma is fixed deterministically and the reply says so,
 * which is faster and cannot rewrite the file into something else.
 */
export interface CodeAssistantState {
  asking: boolean;
  /** False when no text model is selected — the panel says so instead of failing. */
  canAsk: boolean;
  ask: (instruction: string, quickActionId?: string) => Promise<void>;
  /** Write a reply into the buffer. */
  apply: (text: string, mode: 'replace' | 'prepend') => void;
}

export function useCodeAssistant(): CodeAssistantState {
  const modelId = useModelStore((s) => s.selectedModel.text);
  const provider = useModelStore((s) => s.selectedProvider.text);
  const params = useChatStore((s) => s.parameters);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const [asking, setAsking] = useState(false);
  const { repair } = useCodeDiagnostics();

  const apply = useCallback(
    (text: string, mode: 'replace' | 'prepend') => {
      const state = useCodeStore.getState();
      const buffer = state.buffers.find((b) => b.id === state.activeBufferId);
      if (!buffer) return;
      if (mode === 'replace') {
        state.updateBuffer(buffer.id, text.endsWith('\n') ? text : `${text}\n`);
        pushToast(`Applied the reply to ${buffer.name}`);
        return;
      }
      const header = headerComment(buffer.path, text);
      if (header === null) {
        pushToast(`${buffer.name} has no comment syntax — nothing was added`);
        return;
      }
      state.updateBuffer(buffer.id, `${header}${buffer.content}`);
      pushToast(`Added the header to ${buffer.name}`);
    },
    [pushToast],
  );

  const ask = useCallback(
    async (instruction: string, quickActionId?: string) => {
      const state = useCodeStore.getState();
      const buffer = state.buffers.find((b) => b.id === state.activeBufferId) ?? null;
      const pushMessage = state.pushAssistantMessage;
      const fileName = buffer?.name;

      pushMessage({ id: crypto.randomUUID(), role: 'user', text: instruction, ...(fileName ? { fileName } : {}) });

      if (!buffer || buffer.category === 'other') {
        pushMessage({
          id: crypto.randomUUID(),
          role: 'assistant',
          text: 'Open a text or JSON file first — the assistant reads the file you have open.',
          error: true,
        });
        return;
      }

      // A repair the panel can make itself, rather than asking a model to guess.
      if (quickActionId === 'fix' && repair !== null) {
        pushMessage({
          id: crypto.randomUUID(),
          role: 'assistant',
          text: 'The only problem is a trailing comma, which I can remove without a model. Apply it below.',
          apply: 'replace',
          ...(fileName ? { fileName } : {}),
        });
        return;
      }

      if (!modelId) {
        pushMessage({
          id: crypto.randomUUID(),
          role: 'assistant',
          text: 'No text model is selected. Pick one from the model pill in the footer.',
          error: true,
        });
        return;
      }

      const action = quickActionId ? quickActionById(quickActionId) : undefined;
      setAsking(true);
      try {
        const reply = await completeText({
          modelId,
          prompt: buildFilePrompt({
            instruction,
            path: buffer.path,
            content: buffer.content,
            ...(action?.apply ? { apply: action.apply } : {}),
          }),
          params,
          provider,
        });
        if (isEmptyReply(reply)) {
          pushMessage({
            id: crypto.randomUUID(),
            role: 'assistant',
            text: 'The model returned nothing usable.',
            error: true,
          });
          return;
        }
        pushMessage({
          id: crypto.randomUUID(),
          role: 'assistant',
          text: normalizeReply(reply),
          ...(action?.apply ? { apply: action.apply } : {}),
          ...(fileName ? { fileName } : {}),
        });
      } catch (error) {
        pushMessage({
          id: crypto.randomUUID(),
          role: 'assistant',
          text: error instanceof ApiError ? error.message : 'The request failed — is the text runtime running?',
          error: true,
        });
      } finally {
        setAsking(false);
      }
    },
    [modelId, params, provider, repair],
  );

  return { asking, canAsk: Boolean(modelId), ask, apply };
}
