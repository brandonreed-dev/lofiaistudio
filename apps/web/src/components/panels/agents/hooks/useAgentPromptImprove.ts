import { useCallback, useState } from 'react';
import { ApiError } from '@/lib/api';
import { completeText } from '@/lib/services/textService';
import { useModelStore } from '@/stores';
import { useChatStore } from '@/stores/chatStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * The instruction sent to the text model. It asks for the prompt back and nothing
 * else, because the reply replaces the system prompt verbatim.
 */
const INSTRUCTION = [
  'You rewrite system prompts for AI agents.',
  'Rewrite the prompt the user gives you so it is clearer and more actionable:',
  'keep their intent and any facts, and make the role, the constraints and the output they expect explicit.',
  'Answer with the rewritten prompt only — no preamble, no quotes, no explanation.',
].join(' ');

export interface AgentPromptImproveState {
  improving: boolean;
  /** False when no text model is selected — the button says so instead of failing. */
  canImprove: boolean;
  /** Rewrites a system prompt with the shared local text model; `null` when it could not. */
  improve: (prompt: string) => Promise<string | null>;
}

/**
 * "✦ Improve with local model" — the same real rewrite the Image panel's Enhance
 * does, against the shared text model (`modelStore.selectedModel.text` +
 * `chatStore.parameters`). Nothing is invented when no model is selected: the button
 * is disabled and says why.
 */
export function useAgentPromptImprove(): AgentPromptImproveState {
  const modelId = useModelStore((s) => s.selectedModel.text);
  const provider = useModelStore((s) => s.selectedProvider.text);
  const params = useChatStore((s) => s.parameters);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const [improving, setImproving] = useState(false);

  const improve = useCallback(
    async (prompt: string) => {
      if (!prompt.trim()) return null;
      if (!modelId) {
        pushToast('Improve needs a text model — choose one in Chat → Parameters.');
        return null;
      }
      setImproving(true);
      try {
        const reply = await completeText({
          modelId,
          prompt: `${INSTRUCTION}\n\nPrompt: ${prompt.trim()}\n\nRewritten prompt:`,
          params,
          provider,
        });
        const improved = reply.trim().replace(/^["'`]|["'`]$/g, '');
        if (!improved) {
          pushToast('The text model returned nothing usable — the prompt is unchanged.');
          return null;
        }
        return improved;
      } catch (error) {
        pushToast(error instanceof ApiError ? error.message : 'Improve failed — is the text runtime running?');
        return null;
      } finally {
        setImproving(false);
      }
    },
    [modelId, params, provider, pushToast],
  );

  return { improving, canImprove: Boolean(modelId), improve };
}
