import { useCallback, useMemo, useState } from 'react';
import type { Agent, AgentCapabilities } from '@lofiaistudio/shared';
import { createEntity, updateEntity, useCollection } from '@/lib/queries/collections';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useProjectScope } from '../../shared/useProjectScope';
import type { AgentTemplate } from '../agentCatalog';
import {
  agentPayloadFromDraft,
  applyTemplate as applyTemplateToDraft,
  draftFromAgent,
  emptyAgentDraft,
  isDraftDirty,
  nameProblem,
  toggleId,
  type AgentDraft,
} from '../agentEditorHelpers';

/**
 * The editor's one piece of state.
 *
 * The draft is the form, so everything the editor promises — the live preview, the
 * unsaved-changes marker, `Ctrl+S`, the discard guard — reads from here rather than
 * from the DOM. The hook is deliberately unaware of the lightbox: it does not know
 * about tabs, sections or previews, and the component decides when to close.
 *
 * A **partial row is a valid row**: the draft is seeded through `draftFromAgent`,
 * which fills every absent field, so opening an agent written before a field existed
 * cannot throw.
 */
export interface AgentEditorDraftState {
  draft: AgentDraft;
  /** Replace fields wholesale (the form's `onChange` path). */
  patch: (partial: Partial<AgentDraft>) => void;
  /** Flip one capability — the Permissions switches. */
  setCapability: (key: keyof AgentCapabilities, value: boolean) => void;
  /** Add or remove one skill. */
  toggleSkill: (id: string) => void;
  /** Add or remove one workflow. */
  toggleWorkflow: (id: string) => void;
  /** Grant or revoke a whole set of skills at once (the picker's group buttons). */
  setSkills: (ids: string[], selected: boolean) => void;
  /** Fill the draft from a starter persona. */
  applyTemplate: (template: AgentTemplate) => void;
  /** Whether the draft differs from the row it came from. */
  dirty: boolean;
  /** Why the draft cannot be saved yet, or `null`. */
  problem: string | null;
  saving: boolean;
  /** Save, and report whether it worked so the caller can close on success. */
  save: () => Promise<boolean>;
  /** Throw the edits away and go back to the stored row. */
  reset: () => void;
}

export function useAgentEditorDraft(agent?: Agent): AgentEditorDraftState {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  /**
   * The project a **new** agent starts in.
   *
   * Seeded from the Studio-wide scope, because an agent created while a project is selected and then filed in
   * `Internal` would vanish from the list the user created it in. An **existing** agent is never re-scoped this
   * way: its row decides, and the editor's select is the only thing that may change it (`P-3`).
   */
  const createProjectId = useProjectScope().createProjectId;
  const { data: projects = [] } = useCollection('projects');
  // Seeded once, on mount: the lightbox is keyed by agent id, so a different agent
  // mounts a different editor rather than mutating this one's state.
  const [draft, setDraft] = useState<AgentDraft>(() => {
    if (agent) return draftFromAgent(agent);
    const project = projects.find((candidate) => candidate.id === createProjectId);
    return {
      ...emptyAgentDraft(),
      projectId: createProjectId,
      // The name travels with the id, so the card and the search read one story.
      ...(project ? { project: project.name } : {}),
    };
  });
  const [saving, setSaving] = useState(false);

  const patch = useCallback((partial: Partial<AgentDraft>) => {
    setDraft((current) => ({ ...current, ...partial }));
  }, []);

  const setCapability = useCallback((key: keyof AgentCapabilities, value: boolean) => {
    setDraft((current) => ({ ...current, capabilities: { ...current.capabilities, [key]: value } }));
  }, []);

  const toggleSkill = useCallback((id: string) => {
    setDraft((current) => ({ ...current, skillIds: toggleId(current.skillIds, id) }));
  }, []);

  const toggleWorkflow = useCallback((id: string) => {
    setDraft((current) => ({ ...current, workflowIds: toggleId(current.workflowIds, id) }));
  }, []);

  const setSkills = useCallback((ids: string[], selected: boolean) => {
    setDraft((current) => {
      const next = new Set(current.skillIds);
      for (const id of ids) {
        if (selected) next.add(id);
        else next.delete(id);
      }
      return { ...current, skillIds: [...next] };
    });
  }, []);

  const applyTemplate = useCallback((template: AgentTemplate) => {
    setDraft((current) => applyTemplateToDraft(current, template));
  }, []);

  const reset = useCallback(() => setDraft(draftFromAgent(agent)), [agent]);

  const problem = useMemo(() => nameProblem(draft), [draft]);
  const dirty = useMemo(() => isDraftDirty(draft, agent), [draft, agent]);

  const save = useCallback(async (): Promise<boolean> => {
    const blocker = nameProblem(draft);
    if (blocker) {
      pushToast(blocker);
      return false;
    }
    setSaving(true);
    try {
      // `createEntity` / `updateEntity` refresh the collections and push their own
      // "Created successfully" / "Saved changes" toast; a second one here would
      // double up.
      if (agent) await updateEntity('agents', agent.id, agentPayloadFromDraft(draft, agent));
      else await createEntity('agents', agentPayloadFromDraft(draft));
      return true;
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Could not save the agent');
      return false;
    } finally {
      setSaving(false);
    }
  }, [agent, draft, pushToast]);

  return {
    draft,
    patch,
    setCapability,
    toggleSkill,
    toggleWorkflow,
    setSkills,
    applyTemplate,
    dirty,
    problem,
    saving,
    save,
    reset,
  };
}
