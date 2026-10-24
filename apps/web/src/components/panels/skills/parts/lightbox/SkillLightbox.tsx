import { useCallback, useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Wrench, X } from 'lucide-react';
import type { Skill } from '@lofiaistudio/shared';
import { useAppDialog } from '@/components/ui/dialog';
import { useCollection } from '@/lib/queries/collections';
import { useRuntimes } from '@/lib/queries/runtimes';
import { useSkillVersions } from '@/lib/queries/skillVersions';
import { cn } from '@/lib/utils';
import { useOrchestrationStore, type DrawerTab } from '@/stores/orchestrationStore';
import { useSkillActions } from '../../hooks/useSkillActions';
import { useSkillAssociations } from '../../hooks/useSkillAssociations';
import { useSkillDescribe } from '../../hooks/useSkillDescribe';
import { useSkillEditorDraft } from '../../hooks/useSkillEditorDraft';
import { useSkillRunsWindow } from '../../hooks/useSkillRunsWindow';
import { draftForTemplate } from '../../skillEditorHelpers';
import { skillDeleteImpact, skillEntries } from '../../skillHelpers';
import { SkillCategoryChip, SkillExecutionChip } from '../shared/SkillBadges';
import { SkillDefinitionTab } from './SkillDefinitionTab';
import { SkillOverviewTab } from './SkillOverviewTab';
import { SkillSourcePicker } from './SkillSourcePicker';
import { SkillTestTab } from './SkillTestTab';
import { SkillVersionTab } from './SkillVersionTab';

/** The four surfaces this editor has. `configure` is the Definition tab (the create form). */
type SkillTab = 'overview' | 'definition' | 'test' | 'versions';

const TABS: ReadonlyArray<{ id: SkillTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'definition', label: 'Definition' },
  { id: 'test', label: 'Test' },
  { id: 'versions', label: 'Versions' },
];

/**
 * The skill editor, as the mock's lightbox.
 *
 * One surface with four tabs — **Overview** (what it did), **Definition** (what it is), **Test**
 * (run it with real inputs) and **Versions** (publish and restore) — opened from the list instead of
 * the shared quick-create drawer. The drawer still serves its other kinds; a skill's editor is this
 * panel's primary surface rather than a quick-create form, which is why it delegates here. See
 * `docs/skills.md`.
 *
 * Three rules the shell owns, so the tabs do not each reinvent them:
 *
 * - **Closing is guarded.** A dirty form asks before it throws work away, and every way out
 *   (Escape, overlay, ✕, Cancel) goes through the same path.
 * - **`Ctrl+S` saves**, because a form this long is worth the shortcut.
 * - **A new skill is not a record yet.** It opens on the four starting points, and the tabs appear
 *   once there is something to look at.
 */
export function SkillLightbox({
  skill,
  tab,
  onTabChange,
  onClose,
}: {
  skill?: Skill | undefined;
  tab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  onClose: () => void;
}) {
  const dialog = useAppDialog();
  const actions = useSkillActions();
  const editor = useSkillEditorDraft(skill);
  const describe = useSkillDescribe();
  const openDrawer = useOrchestrationStore((state) => state.openDrawer);
  const [picking, setPicking] = useState(!skill);

  const { data: workflows = [] } = useCollection('workflows');
  const { data: versions = [] } = useSkillVersions();
  const { data: runtimes = [] } = useRuntimes();
  const runsWindow = useSkillRunsWindow();
  const { current: currentRuns, dayKeys } = runsWindow;
  const associations = useSkillAssociations(skill ? [skill] : []);

  /** The same derivation the list uses, for one row — so the editor and the table agree. */
  const entry = useMemo(() => {
    if (!skill) return undefined;
    return skillEntries([skill], {
      runs: currentRuns,
      dayKeys,
      associations,
      runtimes,
      versions,
      isStarred: () => false,
    })[0];
  }, [associations, currentRuns, dayKeys, runtimes, skill, versions]);

  const active: SkillTab =
    tab === 'test' || tab === 'versions' || tab === 'overview'
      ? tab
      : tab === 'configure' || tab === 'definition'
        ? 'definition'
        : // `runs` is an agent tab; a skill's runs are shown on Overview.
          'overview';

  const requestClose = useCallback(async () => {
    if (editor.dirty) {
      const confirmed = await dialog.confirm({
        title: 'Discard unsaved changes?',
        message: 'This skill has edits that have not been saved.',
        confirmLabel: 'Discard',
        danger: true,
      });
      if (!confirmed) return;
    }
    onClose();
  }, [dialog, editor.dirty, onClose]);

  const save = useCallback(async () => {
    const saved = await editor.save();
    if (!saved) return;
    // A new skill becomes a real one: re-open the drawer on the row it created, so the id, the
    // Versions tab and everything keyed on it agree.
    if (!skill) openDrawer('skill', saved.id, 'definition');
  }, [editor, openDrawer, skill]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void save();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [save]);

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) void requestClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/55" />
        <Dialog.Content
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[88vh] w-[min(980px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[0_24px_70px_rgba(0,0,0,0.45)]"
          aria-describedby={undefined}
        >
          <div className="flex items-center gap-3 border-b border-[var(--border-c)] px-5 py-4">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)] [&>svg]:h-4 [&>svg]:w-4">
              <Wrench />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Dialog.Title className="m-0 truncate font-mono text-[15px] font-bold">
                  {skill ? skill.name : editor.draft.name.trim() || 'New skill'}
                </Dialog.Title>
                <SkillCategoryChip category={skill ? skill.category : editor.draft.category} />
                <SkillExecutionChip executionType={skill ? skill.executionType : editor.draft.executionType} />
                {editor.dirty && <span className="text-[12px] text-[var(--amber)]">● Unsaved changes</span>}
              </div>
              {skill?.description && (
                <div className="mt-0.5 line-clamp-1 text-[12.5px] text-[var(--text-2)]">{skill.description}</div>
              )}
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-1)] hover:bg-[var(--bg-3)]"
              >
                <X size={16} />
              </button>
            </Dialog.Close>
          </div>

          <div className="flex gap-0.5 border-b border-[var(--border-c)] px-5">
            {TABS.map((tabEntry) => (
              <button
                key={tabEntry.id}
                type="button"
                onClick={() => onTabChange(tabEntry.id)}
                className={cn(
                  '-mb-px cursor-pointer border-0 border-b-2 bg-transparent px-3 py-2.5 text-[13px] font-semibold transition-colors',
                  active === tabEntry.id
                    ? 'border-[var(--accent)] text-[var(--text-0)]'
                    : 'border-transparent text-[var(--text-2)] hover:text-[var(--text-0)]',
                )}
              >
                {tabEntry.label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-5">
            {picking ? (
              <SkillSourcePicker
                describing={describe.describing}
                canUseModel={describe.canUseModel}
                onPick={(template) => {
                  editor.replace(draftForTemplate(template));
                  setPicking(false);
                  onTabChange('definition');
                }}
                onDescribe={(text) => {
                  void describe.describe(text).then((drafted) => {
                    if (!drafted) return;
                    editor.replace(drafted);
                    setPicking(false);
                    onTabChange('definition');
                  });
                }}
              />
            ) : active === 'definition' ? (
              <SkillDefinitionTab draft={editor.draft} patch={editor.patch} workflows={workflows} runtimes={runtimes} />
            ) : active === 'test' && skill ? (
              <SkillTestTab skill={skill} />
            ) : active === 'versions' && skill ? (
              <SkillVersionTab skill={skill} dirty={editor.dirty} />
            ) : skill ? (
              <SkillOverviewTab
                skill={skill}
                entry={entry}
                busy={actions.busy}
                onRun={() => void actions.run(skill)}
                onOpenServers={actions.openServers}
              />
            ) : (
              // A new skill with no row yet: Overview has nothing to report, so it says so rather
              // than rendering zeros for a record that does not exist.
              <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] p-5 text-[13px] text-[var(--text-2)]">
                This skill has not been saved yet. Fill in the Definition tab, then Save — the run figures appear here
                once it exists.
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 border-t border-[var(--border-c)] px-5 py-3.5">
            {skill && (
              <button
                type="button"
                onClick={() => {
                  if (entry) void actions.remove(skill, skillDeleteImpact(entry));
                }}
                className="h-8 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-[13px] font-semibold text-[var(--red)]"
              >
                Delete…
              </button>
            )}
            {editor.problem && active === 'definition' && (
              <span className="text-[12px] text-[var(--amber)]">{editor.problem}</span>
            )}
            <div className="ml-auto flex items-center gap-2">
              {editor.dirty && (
                <button
                  type="button"
                  onClick={editor.reset}
                  className="h-8 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-[13px] font-semibold"
                >
                  Discard
                </button>
              )}
              <button
                type="button"
                onClick={() => void requestClose()}
                className="h-8 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-[13px] font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={editor.saving || Boolean(editor.problem) || (!editor.dirty && Boolean(skill))}
                onClick={() => void save()}
                className="h-8 cursor-pointer rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {editor.saving ? 'Saving…' : skill ? 'Save changes' : 'Create skill'}
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
      {dialog.dialog}
    </Dialog.Root>
  );
}
