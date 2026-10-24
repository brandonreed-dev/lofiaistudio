import { useCallback, useState } from 'react';
import { ApiError } from '@/lib/api';
import { completeText } from '@/lib/services/textService';
import { useModelStore, useOrchestrationStore } from '@/stores';
import { useChatStore } from '@/stores/chatStore';
import { applyDescribedSkill, describeSkillPrompt, draftFromDescription, type SkillDraft } from '../skillEditorHelpers';

export interface SkillDescribeState {
  describing: boolean;
  /** False when no text model is selected — the draft then comes from the description alone. */
  canUseModel: boolean;
  /**
   * Draft a skill from a sentence.
   *
   * With a text model selected the reply is parsed as JSON and folded into a draft derived from
   * the sentence; with none, that derived draft *is* the answer. Either way the result is a
   * **starting point** the user reviews, and the toast says which path ran rather than implying a
   * model was involved when it was not.
   */
  describe: (description: string) => Promise<SkillDraft | null>;
}

export function useSkillDescribe(): SkillDescribeState {
  const modelId = useModelStore((s) => s.selectedModel.text);
  const provider = useModelStore((s) => s.selectedProvider.text);
  const params = useChatStore((s) => s.parameters);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const [describing, setDescribing] = useState(false);

  const describe = useCallback(
    async (description: string): Promise<SkillDraft | null> => {
      const text = description.trim();
      if (!text) {
        pushToast('Describe what the skill should do first.');
        return null;
      }

      const fallback = draftFromDescription(text);
      if (!modelId) {
        pushToast('No text model is selected — drafted the definition from your description.');
        return fallback;
      }

      setDescribing(true);
      try {
        const reply = await completeText({
          modelId,
          prompt: describeSkillPrompt(text),
          params,
          provider,
        });
        const applied = applyDescribedSkill(fallback, reply);
        pushToast('Draft ready — review the fields, then save.');
        return applied;
      } catch (error) {
        pushToast(
          error instanceof ApiError
            ? `${error.message} — drafted from your description instead.`
            : 'The text model did not answer — drafted from your description instead.',
        );
        return fallback;
      } finally {
        setDescribing(false);
      }
    },
    [modelId, params, provider, pushToast],
  );

  return { describing, canUseModel: Boolean(modelId), describe };
}
