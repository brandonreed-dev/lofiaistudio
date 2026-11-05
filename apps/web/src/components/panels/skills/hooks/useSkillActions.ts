import { useCallback, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Skill } from '@lofiaistudio/shared';
import { triggerDownload, useAppDialog } from '@/components/ui/dialog';
import { createEntity, deleteEntity, refreshCollections, updateEntity } from '@/lib/queries/collections';
import { api } from '@/lib/api';
import { pathForView } from '@/routes/routePaths';
import { useOrchestrationStore, type DrawerTab } from '@/stores/orchestrationStore';
import { projectIdForCreate } from '@/stores/projectScopeStore';
import { duplicateSkillPayload, importEntries, skillImportPayload, skillRequestBody } from '../skillEditorHelpers';

/** What the execute endpoint answers, whichever execution type ran. */
interface ExecuteAnswer {
  kind?: 'http' | 'workflow' | 'internal';
  status?: number;
  result?: unknown;
  note?: string;
  run?: { workflowName?: string; status?: string };
}

/**
 * The panel's one write surface.
 *
 * Called once at the root and handed down, so the table, the grid, the ⋯ menu, the bulk bar and
 * the editor share a single path for every action — including the error handling, which is the
 * part that drifts when five components each own their own copy.
 *
 * Nothing here writes a *measurement*: a run is recorded by the server when the skill executes,
 * so the panel never invents a count.
 */
export interface SkillActions {
  /** Test-run a skill and report what the server actually did. */
  run: (skill: Skill) => Promise<void>;
  setEnabled: (skill: Skill, enabled: boolean) => Promise<void>;
  duplicate: (skill: Skill) => Promise<void>;
  remove: (skill: Skill, impact: string) => Promise<void>;
  exportSkill: (skill: Skill) => void;
  /** Import one or more JSON files. Reports both halves of a partial run. */
  importFiles: (files: FileList | null) => Promise<void>;
  /** Import a pasted definition. Answers whether it worked, for the dialog's message. */
  importJson: (text: string) => Promise<boolean>;
  /** Grant the skill to agents, by adding it to their `skillIds`. */
  grantToAgents: (skill: Skill, targets: Array<{ id: string; name: string; skillIds?: string[] }>) => Promise<void>;
  /** Open the editor: a skill to change one, nothing to create one. */
  open: (skill?: Skill, tab?: DrawerTab) => void;
  /** The Servers page, where a runtime the skills need can actually be started. */
  openServers: () => void;
  /**
   * The shared confirm/prompt dialog element.
   *
   * `useAppDialog`'s state is component-local, so the component that awaits `confirm()` must also
   * render its element — the gap the Integrations pass found, where the promise never resolved
   * because nothing rendered the dialog.
   */
  dialog: ReactNode;
  /** True while an action is in flight, so buttons can be disabled. */
  busy: boolean;
}

export function useSkillActions(): SkillActions {
  const navigate = useNavigate();
  const dialog = useAppDialog();
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const openDrawer = useOrchestrationStore((state) => state.openDrawer);
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (skill: Skill) => {
      setBusy(true);
      try {
        // No input: the server merges the skill's own `runInputDefaults`, so a one-click run
        // uses exactly the defaults the editor shows. The Test tab is where inputs are typed.
        const answer = await api<ExecuteAnswer>(`/api/skills/${skill.id}/execute`, {
          method: 'POST',
          body: JSON.stringify({ input: {} }),
        });
        pushToast(describeRun(skill, answer));
      } catch (error) {
        // The failure is recorded as a run too; this is the human-facing half.
        pushToast(error instanceof Error ? error.message : `Could not run ${skill.name}`);
      } finally {
        setBusy(false);
      }
    },
    [pushToast],
  );

  const setEnabled = useCallback(
    async (skill: Skill, enabled: boolean) => {
      try {
        await updateEntity('skills', skill.id, { enabled });
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Could not update the skill');
      }
    },
    [pushToast],
  );

  const duplicate = useCallback(
    async (skill: Skill) => {
      try {
        // A copy stays where the original lives, not where the Studio happens to be scoped.
        await createEntity('skills', skillRequestBody(duplicateSkillPayload(skill)));
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Could not duplicate the skill');
      }
    },
    [pushToast],
  );

  const remove = useCallback(
    async (skill: Skill, impact: string) => {
      const confirmed = await dialog.confirm({
        title: `Delete ${skill.name}?`,
        message: impact,
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!confirmed) return;
      try {
        await deleteEntity('skills', skill.id);
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Could not delete the skill');
      }
    },
    [dialog, pushToast],
  );

  const exportSkill = useCallback((skill: Skill) => {
    // The skill's own record, so an export round-trips through Import.
    triggerDownload(`${skill.name}.json`, skill);
  }, []);

  const importJson = useCallback(
    async (text: string): Promise<boolean> => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        pushToast('That is not valid JSON');
        return false;
      }

      const payloads = importEntries(parsed)
        .map((entry) => skillImportPayload(entry))
        .filter((payload): payload is Partial<Skill> => payload !== null);

      if (payloads.length === 0) {
        pushToast('Nothing to import — a skill needs a name');
        return false;
      }

      let created = 0;
      for (const payload of payloads) {
        try {
          // An imported skill belongs to the scope that imported it; a bundle default says
          // `scope: 'global'` instead, which is what keeps the shipped content everywhere.
          await createEntity('skills', { ...payload, projectId: projectIdForCreate() });
          created += 1;
        } catch (error) {
          // Per entry, and reported at the end: a batch that half-succeeds must not claim to
          // have succeeded, which is what the old panel's unconditional toast did.
          pushToast(`${payload.name}: ${error instanceof Error ? error.message : 'could not be imported'}`);
        }
      }
      if (created > 0) pushToast(created === 1 ? 'Imported 1 skill' : `Imported ${created} skills`);
      return created > 0;
    },
    [pushToast],
  );

  const importFiles = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      for (const file of Array.from(files)) {
        const text = await file.text().catch(() => null);
        if (text === null) {
          pushToast(`Could not read ${file.name}`);
          continue;
        }
        await importJson(text);
      }
    },
    [importJson, pushToast],
  );

  const grantToAgents = useCallback(
    async (skill: Skill, targets: Array<{ id: string; name: string; skillIds?: string[] }>) => {
      let granted = 0;
      for (const agent of targets) {
        if ((agent.skillIds ?? []).includes(skill.id)) continue;
        try {
          await updateEntity('agents', agent.id, { skillIds: [...(agent.skillIds ?? []), skill.id] });
          granted += 1;
        } catch (error) {
          pushToast(`${agent.name}: ${error instanceof Error ? error.message : 'could not be updated'}`);
        }
      }
      if (granted > 0) pushToast(`Granted ${skill.name} to ${granted} agent${granted === 1 ? '' : 's'}`);
      refreshCollections();
    },
    [pushToast],
  );

  const open = useCallback(
    (skill?: Skill, tab?: DrawerTab) => {
      openDrawer('skill', skill?.id ?? null, tab);
    },
    [openDrawer],
  );

  const openServers = useCallback(() => {
    navigate(pathForView('servers'));
  }, [navigate]);

  return {
    run,
    setEnabled,
    duplicate,
    remove,
    exportSkill,
    importFiles,
    importJson,
    grantToAgents,
    open,
    openServers,
    dialog: dialog.dialog,
    busy,
  };
}

/** One line describing what a run did, from the answer the server gave. */
function describeRun(skill: Skill, answer: ExecuteAnswer): string {
  if (answer.kind === 'workflow') {
    const name = answer.run?.workflowName ?? 'the workflow';
    return `${skill.name} triggered ${name} (${answer.run?.status ?? 'started'})`;
  }
  if (answer.kind === 'internal') {
    return answer.note ?? `${skill.name} has no executor in this build`;
  }
  return `${skill.name} → HTTP ${answer.status ?? '?'}`;
}
