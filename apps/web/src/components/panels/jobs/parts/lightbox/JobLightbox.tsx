import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { Agent, TaskSchedule, Workflow } from '@lofiaistudio/shared';
import { IMPLEMENTED_JOB_EVENTS, TASK_SCHEDULE_TRIGGERS } from '@lofiaistudio/shared';
import { useAppDialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { JOB_TRIGGER_LABELS } from '../../jobCatalog';
import { defaultJobDraft, draftFromSchedule, draftsDiffer, jobDraftProblem } from '../../jobEditorHelpers';
import { useJobActions } from '../../hooks/useJobActions';
import type { JobDraft, JobTargetKind } from '../../types';
import { JobKindIcon } from '../shared/JobBadges';
import { JobPreviewRail } from './JobPreviewRail';
import { JobScheduleBuilder } from './JobScheduleBuilder';

/**
 * The Jobs panel's editor.
 *
 * The panel owns this lightbox rather than using the shared quick-create drawer, for the same
 * reason the Agents and Integrations panels own theirs: the draft is the only writable state, and
 * a live preview, an unsaved marker, `Ctrl+S` and a discard guard all need it in hand — a
 * `FormData`-driven form cannot provide any of those. `QuickDrawer` delegates the `'job'` kind
 * here, so every existing entry point keeps working without knowing which shell it gets.
 *
 * **Two things it deliberately does not offer**, because nothing would read them:
 *  - A retry / timeout / catch-up section. `TaskSchedule` has no such fields, and a switch that
 *    writes nothing is the "setting with no effect" `docs/agents.md` documents for `agentId`.
 *  - The Event trigger while no source emits one. `IMPLEMENTED_JOB_EVENTS` is the subset of
 *    `JOB_EVENTS` that a source actually emits, so the picker cannot offer a trigger that can never
 *    fire — and a flag is flipped in the same change as its source. Six events have one today; the
 *    four watchers still to come (`output.created`, `task.assigned`, `calendar.event.starting`,
 *    `email.needs_reply`) are not offered until they do.
 */
export function JobLightbox({
  schedule,
  workflows,
  agents,
  onClose,
}: {
  /** The job being edited, or `null` for a new one. */
  schedule: TaskSchedule | null;
  workflows: Workflow[];
  agents: Agent[];
  onClose: () => void;
}) {
  const dialog = useAppDialog();
  const { save, remove } = useJobActions();

  const baseline = useMemo(() => (schedule ? draftFromSchedule(schedule) : defaultJobDraft()), [schedule]);
  const [draft, setDraft] = useState<JobDraft>(baseline);
  const [saving, setSaving] = useState(false);

  const dirty = draftsDiffer(draft, baseline);
  const problem = jobDraftProblem(draft);
  const targets: { id: string; name: string }[] = draft.kind === 'workflow' ? workflows : agents;

  const patch = (next: Partial<JobDraft>) => setDraft((current) => ({ ...current, ...next }));

  const commit = async () => {
    if (problem || saving) return;
    setSaving(true);
    try {
      await save(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const requestClose = async () => {
    if (!dirty) {
      onClose();
      return;
    }
    const discard = await dialog.confirm({
      title: 'Discard changes?',
      message: 'This job has unsaved changes.',
      confirmLabel: 'Discard',
      danger: true,
    });
    if (discard) onClose();
  };

  const requestDelete = async () => {
    if (!schedule) return;
    const confirmed = await dialog.confirm({
      title: `Delete “${schedule.name}”?`,
      message: 'The job stops running. Its run history stays in History.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!confirmed) return;
    await remove(schedule);
    onClose();
  };

  // `Ctrl+S` saves from anywhere in the form, including while typing in a field, and Escape
  // closes it — this overlay is not a Radix dialog, so it owns both keys itself (the rule that
  // each component handles Escape for the overlays it renders). No dependency list on purpose:
  // the handler closes over the current draft, so it is re-bound each render rather than
  // reading a stale one.
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        void requestClose();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key === 's') {
        event.preventDefault();
        void commit();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  });

  // A trigger the draft already carries stays offered even when nothing emits it, so an existing
  // event-driven job is editable rather than silently rewritten.
  const triggerOptions = TASK_SCHEDULE_TRIGGERS.filter(
    (trigger) => trigger !== 'event' || IMPLEMENTED_JOB_EVENTS.length > 0 || draft.trigger === 'event',
  );

  const triggerButton = (trigger: (typeof TASK_SCHEDULE_TRIGGERS)[number]) =>
    cn(
      'cursor-pointer rounded-xl border px-3 py-2 text-[13px] font-semibold transition-colors',
      draft.trigger === trigger
        ? 'border-[var(--accent)] bg-[rgba(124,92,255,0.12)] text-[var(--accent)]'
        : 'border-[var(--border-c)] bg-[var(--bg-2)] text-[var(--text-1)] hover:bg-[var(--bg-3)]',
    );

  return (
    <>
      {dialog.dialog}

      <div className="fixed inset-0 z-[90] grid place-items-center bg-black/60 p-5">
        <div
          role="dialog"
          aria-modal="true"
          aria-label={schedule ? `Edit ${schedule.name}` : 'New job'}
          className="flex h-[min(700px,92vh)] w-[min(960px,96vw)] flex-col overflow-hidden rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]"
        >
          <header className="flex items-center gap-3 border-b border-[var(--border-c)] px-5 py-3.5">
            <JobKindIcon kind={draft.kind} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-semibold">{schedule ? schedule.name : 'New job'}</div>
              <div className="text-xs text-[var(--text-2)]">Decide what runs and when</div>
            </div>
            <button
              type="button"
              aria-label="Close the editor"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
              onClick={() => void requestClose()}
            >
              <X size={16} />
            </button>
          </header>

          <div className="flex min-h-0 flex-1">
            <div className="flex-1 overflow-auto px-6 py-5">
              <section className="mb-6">
                <h3 className="text-[15px] font-semibold">What to run</h3>
                <p className="mb-3 text-xs text-[var(--text-2)]">Pick a workflow or an agent task.</p>

                <div className="mb-3">
                  <Field label="Job name">
                    <Input
                      value={draft.name}
                      placeholder="e.g. Morning inbox digest"
                      onChange={(event) => patch({ name: event.target.value })}
                    />
                  </Field>
                </div>

                <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="What this job runs">
                  {(['workflow', 'agent'] as JobTargetKind[]).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      aria-pressed={draft.kind === kind}
                      className={cn(
                        'cursor-pointer rounded-xl border px-3 py-2 text-[13px] font-semibold transition-colors',
                        draft.kind === kind
                          ? 'border-[var(--accent)] bg-[rgba(124,92,255,0.12)] text-[var(--accent)]'
                          : 'border-[var(--border-c)] bg-[var(--bg-2)] text-[var(--text-1)] hover:bg-[var(--bg-3)]',
                      )}
                      // The two id spaces are unrelated, so switching kind clears the target.
                      onClick={() => patch({ kind, targetId: '' })}
                    >
                      {kind === 'workflow' ? 'Workflow' : 'Agent task'}
                    </button>
                  ))}
                </div>

                <Field label={draft.kind === 'workflow' ? 'Workflow' : 'Agent'}>
                  <Select value={draft.targetId} onChange={(event) => patch({ targetId: event.target.value })}>
                    <option value="">{draft.kind === 'workflow' ? 'Choose a workflow…' : 'Choose an agent…'}</option>
                    {targets.map((target) => (
                      <option key={target.id} value={target.id}>
                        {target.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </section>

              <section className="mb-6">
                <h3 className="text-[15px] font-semibold">When</h3>
                <p className="mb-3 text-xs text-[var(--text-2)]">What makes this job start.</p>

                <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Trigger">
                  {triggerOptions.map((trigger) => (
                    <button
                      key={trigger}
                      type="button"
                      aria-pressed={draft.trigger === trigger}
                      className={triggerButton(trigger)}
                      onClick={() => patch({ trigger })}
                    >
                      {JOB_TRIGGER_LABELS[trigger]}
                    </button>
                  ))}
                </div>

                {draft.trigger === 'schedule' ? (
                  <JobScheduleBuilder spec={draft.schedule} onChange={(next) => patch({ schedule: next })} />
                ) : null}

                {draft.trigger === 'event' ? (
                  <Field label="Event">
                    <Select
                      value={draft.event}
                      onChange={(event) => patch({ event: event.target.value as JobDraft['event'] })}
                    >
                      <option value="">Choose an event…</option>
                      {IMPLEMENTED_JOB_EVENTS.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : null}

                {draft.trigger === 'manual' ? (
                  <p className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-2 text-xs text-[var(--text-2)]">
                    A manual job runs only when you press Run — from this panel, the Dashboard, or an agent.
                  </p>
                ) : null}
              </section>

              {draft.trigger === 'manual' ? null : (
                <section>
                  <div className="flex items-center gap-3 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-2">
                    <div className="flex-1">
                      <div className="text-[13px] font-semibold">Enabled</div>
                      <div className="text-xs text-[var(--text-2)]">
                        {draft.trigger === 'event'
                          ? 'While off, the dispatcher leaves it alone.'
                          : 'While off, the scheduler leaves it alone.'}
                      </div>
                    </div>
                    <Switch checked={draft.enabled} label="Enabled" onChange={(next) => patch({ enabled: next })} />
                  </div>
                </section>
              )}
            </div>

            <div className="w-[290px] flex-none overflow-auto border-l border-[var(--border-c)] bg-[var(--bg-2)]">
              <JobPreviewRail draft={draft} />
            </div>
          </div>

          <footer className="flex flex-wrap items-center gap-2 border-t border-[var(--border-c)] px-5 py-3">
            {schedule ? (
              <button
                type="button"
                className="cursor-pointer rounded-md border-0 bg-transparent px-2 py-1.5 text-[13px] font-medium text-[var(--red)]"
                onClick={() => void requestDelete()}
              >
                Delete
              </button>
            ) : null}

            <span className="flex-1" />

            {dirty ? (
              <span className="text-xs font-semibold text-[var(--accent)]" role="status">
                ● Unsaved changes
              </span>
            ) : null}

            <button
              type="button"
              className="cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-1.5 text-[13px] font-medium transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => void requestClose()}
            >
              Cancel
            </button>
            <button
              type="button"
              className="cursor-pointer rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50"
              disabled={Boolean(problem) || saving}
              title={problem ?? 'Save (Ctrl+S)'}
              onClick={() => void commit()}
            >
              {schedule ? 'Save changes' : 'Create job'}
            </button>
          </footer>
        </div>
      </div>
    </>
  );
}
