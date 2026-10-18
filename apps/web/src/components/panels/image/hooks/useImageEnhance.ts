import { useCallback, useState } from 'react';
import { ApiError } from '@/lib/api';
import { completeText } from '@/lib/services/textService';
import { useModelStore } from '@/stores';
import { useChatStore } from '@/stores/chatStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { normalizeEnhancedPrompt } from '../imagePromptHelpers';

/**
 * The instruction sent to the text model. It asks for the prompt back and
 * nothing else, because the reply replaces the prompt box verbatim.
 */
const INSTRUCTION = [
  'You rewrite image-generation prompts.',
  'Rewrite the prompt the user gives you so it is more specific and visually descriptive:',
  'keep their subject, and add concrete detail, lighting, composition and style words.',
  'Answer with the rewritten prompt only — one line, no preamble, no quotes, no explanation.',
].join(' ');

export interface ImageEnhanceState {
  enhancing: boolean;
  /** False when no text model is selected — the button says so instead of failing. */
  canEnhance: boolean;
  /** Rewrites `prompt` with the shared local text model; `null` when it could not. */
  enhance: (prompt: string) => Promise<string | null>;
}

/**
 * "✦ Enhance" — a real rewrite by the same local text model the Chat, Inbox and
 * Calendar panels run on (`modelStore.selectedModel.text` + `chatStore.parameters`),
 * not a canned string. The caller decides what to do with the returned prompt.
 */
export function useImageEnhance(): ImageEnhanceState {
  const modelId = useModelStore((s) => s.selectedModel.text);
  const provider = useModelStore((s) => s.selectedProvider.text);
  const params = useChatStore((s) => s.parameters);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const [enhancing, setEnhancing] = useState(false);

  const enhance = useCallback(
    async (prompt: string) => {
      if (!prompt.trim()) return null;
      if (!modelId) {
        pushToast('Enhance needs a text model — choose one in Chat → Parameters.');
        return null;
      }
      setEnhancing(true);
      try {
        const reply = await completeText({
          modelId,
          prompt: `${INSTRUCTION}\n\nPrompt: ${prompt.trim()}\n\nRewritten prompt:`,
          params,
          provider,
        });
        const enhanced = normalizeEnhancedPrompt(reply);
        if (!enhanced) {
          pushToast('The text model returned nothing usable — the prompt is unchanged.');
          return null;
        }
        return enhanced;
      } catch (error) {
        pushToast(error instanceof ApiError ? error.message : 'Enhance failed — is the text runtime running?');
        return null;
      } finally {
        setEnhancing(false);
      }
    },
    [modelId, params, provider, pushToast],
  );

  return { enhancing, canEnhance: Boolean(modelId), enhance };
}
