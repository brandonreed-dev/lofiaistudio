import { useCallback, useMemo } from 'react';
import type { TaskSchedule } from '@lofiaistudio/shared';
import { createEntity, deleteEntity, runJob, updateEntity } from '@/lib/queries/collections';
import { useJobsStore } from '@/stores/jobsStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { projectIdForCreate } from '@/stores/projectScopeStore';
import { schedulePayload } from '../jobEditorHelpers';
import type { JobDraft } from '../types';

/**
 * Everything the Jobs panel writes, in one place.
 *
 * Called once at the root and handed down as a single object, so a card, its ⋯ menu, the
 * editor and the run drawer share one path — including the error handling, which is the part
 * that drifts when three components each own a copy (`useTaskBoard`'s reasoning).
 *
 * Every action reports a failure rather than swallowing it: the run endpoint answers a 400 for
 * a job that names nothing to run and a 404 for a workflow that was deleted, and both are
 * worth saying out loud.
 */
export interface JobActions {
  /** Fire a job now, whatever its trigger. */
  run: (schedule: TaskSchedule) => Promise<void>;
  /** Flip `enabled`, which gates the tick for a scheduled job and the dispatcher for an event one. */
  toggle: (schedule: TaskSchedule) => Promise<void>;
  /** Copy a job, paused, with no history. */
  duplicate: (schedule: TaskSchedule) => Promise<void>;
  copyCron: (schedule: TaskSchedule) => Promise<void>;
  remove: (schedule: TaskSchedule) => Promise<void>;
  /** Create or update from an editor draft. */
  save: (draft: JobDraft) => Promise<void>;
}

function describeError(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function useJobActions(): JobActions {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const selectRun = useJobsStore((state) => state.selectRun);

  const run = useCallback(
    async (schedule: TaskSchedule) => {
      try {
        await runJob(schedule.id);
      } catch (error) {
        pushToast(describeError(error, `Could not run ${schedule.name}.`));
      }
    },
    [pushToast],
  );

  const toggle = useCallback(
    async (schedule: TaskSchedule) => {
      try {
        await updateEntity('taskSchedules', schedule.id, { enabled: !schedule.enabled });
      } catch (error) {
        pushToast(describeError(error, `Could not ${schedule.enabled ? 'pause' : 'enable'} ${schedule.name}.`));
      }
    },
    [pushToast],
  );

  const duplicate = useCallback(
    async (schedule: TaskSchedule) => {
      // The copy starts paused, so it cannot fire before anyone has looked at it, and it
      // carries no next run or last status: a copy has no history.
      const {
        id: _id,
        createdAt: _createdAt,
        updatedAt: _updatedAt,
        nextRunAt: _nextRunAt,
        lastRunAt: _lastRunAt,
        lastStatus: _lastStatus,
        ...rest
      } = schedule;
      try {
        // A copy keeps the original's project, so duplicating a job does not quietly re-home it
        // (the payload spreads `rest`, which now carries `projectId`).
        await createEntity('taskSchedules', { ...rest, name: `${schedule.name} copy`, enabled: false });
      } catch (error) {
        pushToast(describeError(error, `Could not duplicate ${schedule.name}.`));
      }
    },
    [pushToast],
  );

  const copyCron = useCallback(
    async (schedule: TaskSchedule) => {
      if (!schedule.cron) return;
      try {
        await navigator.clipboard.writeText(schedule.cron);
        pushToast(`Copied ${schedule.cron}`);
      } catch {
        // Clipboard access can be refused; the expression is on screen to copy by hand.
        pushToast('Could not reach the clipboard.');
      }
    },
    [pushToast],
  );

  const remove = useCallback(
    async (schedule: TaskSchedule) => {
      try {
        await deleteEntity('taskSchedules', schedule.id);
        // A deleted job's run drawer would have nothing left to describe.
        selectRun(null);
      } catch (error) {
        pushToast(describeError(error, `Could not delete ${schedule.name}.`));
      }
    },
    [pushToast, selectRun],
  );

  const save = useCallback(
    async (draft: JobDraft) => {
      const payload = schedulePayload(draft);
      try {
        if (draft.id) await updateEntity('taskSchedules', draft.id, payload);
        // A new job belongs to the scope that created it (All projects → Internal). An edit leaves
        // `projectId` out, so a saved job keeps the attribution it already had.
        else await createEntity('taskSchedules', { ...payload, projectId: projectIdForCreate() });
      } catch (error) {
        pushToast(describeError(error, `Could not save ${payload.name ?? 'the job'}.`));
      }
    },
    [pushToast],
  );

  return useMemo(
    () => ({ run, toggle, duplicate, copyCron, remove, save }),
    [copyCron, duplicate, remove, run, save, toggle],
  );
}
