import { useCallback, useState } from 'react';
import type { Skill } from '@lofiaistudio/shared';
import { createEntity, updateEntity } from '@/lib/queries/collections';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { projectIdForCreate } from '@/stores/projectScopeStore';
import {
  draftProblem,
  draftToPayload,
  emptySkillDraft,
  skillDraftDirty,
  skillDraftIsEmpty,
  skillRequestBody,
  skillToDraft,
  type SkillDraft,
} from '../skillEditorHelpers';

/**
 * The editor's one writable state.
 *
 * A draft rather than a `FormData` because the live preview, the `● Unsaved changes` marker,
 * `Ctrl+S` and the discard guard all need the form in hand — the same reason the Agents, Jobs and
 * Integrations editors keep theirs.
 *
 * The draft is **re-seeded from the saved row** after a save, which is what makes the dirty marker
 * honest: the payload trims its text, so comparing the typed draft against the stored row would
 * otherwise leave a skill looking edited the moment it was saved.
 */
export interface SkillEditorDraftState {
  draft: SkillDraft;
  patch: (partial: Partial<SkillDraft>) => void;
  /** True when the draft differs from the stored row (or, for a new skill, has anything in it). */
  dirty: boolean;
  /** What would block a save, or `null`. Total, because it runs during render. */
  problem: string | null;
  saving: boolean;
  /** Creates or updates, and answers with the stored row (`null` when it failed). */
  save: () => Promise<Skill | null>;
  /** Put the form back to the stored row (or to a blank draft). */
  reset: () => void;
  /** Replace the whole draft — used by the "describe it" path. */
  replace: (draft: SkillDraft) => void;
}

export function useSkillEditorDraft(skill: Skill | undefined): SkillEditorDraftState {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const [draft, setDraft] = useState<SkillDraft>(() => (skill ? skillToDraft(skill) : emptySkillDraft()));
  const [saving, setSaving] = useState(false);

  const patch = useCallback((partial: Partial<SkillDraft>) => {
    setDraft((current) => ({ ...current, ...partial }));
  }, []);

  const replace = useCallback((next: SkillDraft) => setDraft(next), []);

  const reset = useCallback(() => setDraft(skill ? skillToDraft(skill) : emptySkillDraft()), [skill]);

  const save = useCallback(async (): Promise<Skill | null> => {
    const problem = draftProblem(draft);
    if (problem) {
      pushToast(problem);
      return null;
    }

    setSaving(true);
    try {
      const payload = draftToPayload(draft);
      const body = skillRequestBody(payload);
      // A new skill belongs to the project the Studio is scoped to (All projects → Internal). An
      // update deliberately leaves `projectId` out: `PUT` merges, so the stored attribution survives
      // an edit that did not mean to re-scope the skill.
      if (!skill) body.projectId = projectIdForCreate();
      const saved = skill ? await updateEntity('skills', skill.id, body) : await createEntity('skills', body);
      // Re-seed from what was stored, so trimming cannot leave the form looking dirty.
      setDraft(skillToDraft(saved));
      return saved;
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Could not save the skill');
      return null;
    } finally {
      setSaving(false);
    }
  }, [draft, pushToast, skill]);

  return {
    draft,
    patch,
    dirty: skill ? skillDraftDirty(draft, skill) : !skillDraftIsEmpty(draft),
    problem: draftProblem(draft),
    saving,
    save,
    reset,
    replace,
  };
}
