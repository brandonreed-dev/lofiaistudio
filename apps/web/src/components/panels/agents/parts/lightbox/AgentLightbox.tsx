import { useCallback, useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { Agent } from '@lofiaistudio/shared';
import { useAppDialog } from '@/components/ui/dialog';
import { useCollection } from '@/lib/queries/collections';
import { cn } from '@/lib/utils';
import type { DrawerTab } from '@/stores/orchestrationStore';
import { deleteImpact, EMPTY_ASSOCIATIONS, runsForAgent, runStats } from '../../agentHelpers';
import { draftPreviewAgent } from '../../agentEditorHelpers';
import { useAgentActions } from '../../hooks/useAgentActions';
import { useAgentAssociations } from '../../hooks/useAgentAssociations';
import { useAgentEditorDraft } from '../../hooks/useAgentEditorDraft';
import { useAgentRunsWindow } from '../../hooks/useAgentRunsWindow';
import { AgentAvatar } from '../shared/AgentAvatar';
import { AgentConfigureTab } from './AgentConfigureTab';
import { AgentOverviewTab } from './AgentOverviewTab';
import { AgentRunsTab } from './AgentRunsTab';
import { AgentTemplatePicker } from './AgentTemplatePicker';

/**
 * The agent editor, as the mock's lightbox.
 *
 * One surface with three tabs — **Overview** (what the agent actually did), **Configure**
 * (what it is) and **Runs** (the recorded rows behind those figures) — opened from the
 * roster instead of the shared quick-create drawer. The drawer still serves the other five
 * kinds; an agent's editor is this panel's primary surface rather than a quick-create form,
 * which is why it is the one panel that does not use it. See `docs/agents.md`.
 *
 * Three rules the shell owns, so the tabs do not each reinvent them:
 *
 * - **Closing is guarded.** A dirty Configure tab asks before it throws work away, and
 *   every way out (Escape, overlay, ✕, Cancel) goes through the same path.
 * - **`Ctrl+S` saves**, because a form this long is worth a keyboard shortcut and the
 *   browser's own save dialog is not what the user wants.
 * - **A new agent is not a record yet.** It opens on the template picker, and the tabs
 *   appear once there is something to look at.
 */
export function AgentLightbox({
  agent,
  tab,
  onTabChange,
  onClose,
}: {
  agent?: Agent | undefined;
  tab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  onClose: () => void;
}) {
  const dialog = useAppDialog();
  const actions = useAgentActions();
  const editor = useAgentEditorDraft(agent);
  const [picking, setPicking] = useState(!agent);

  const { data: skills = [] } = useCollection('skills');
  const { data: workflows = [] } = useCollection('workflows');
  const { data: projects = [] } = useCollection('projects');
  const runsWindow = useAgentRunsWindow();
  // Destructured so the memo dependencies are the plain arrays rather than a fresh object
  // every render (the same rule the panel follows).
  const { current: currentRuns, dayKeys } = runsWindow;
  const scopedAgents = useMemo(() => (agent ? [agent] : []), [agent]);
  const associations = useAgentAssociations(scopedAgents);

  // One window, filtered for this agent: the lightbox and the panel share the query, so
  // opening an editor costs no extra request.
  const runs = useMemo(() => (agent ? runsForAgent(currentRuns, agent.id) : []), [agent, currentRuns]);
  const stats = useMemo(() => (agent ? runStats(runs, dayKeys) : undefined), [agent, dayKeys, runs]);
  const agentAssociations = agent ? associations.get(agent.id) : undefined;

  const activeTab: DrawerTab = agent ? tab : 'configure';
  const preview = draftPreviewAgent(editor.draft, agent);
  const displayName = editor.draft.name.trim() || 'New agent';
  const canSave = !editor.problem && !editor.saving;

  const save = useCallback(async () => {
    const saved = await editor.save();
    if (saved) onClose();
  }, [editor, onClose]);

  const requestClose = useCallback(async () => {
    if (activeTab === 'configure' && editor.dirty) {
      const discard = await dialog.confirm({
        title: 'Discard changes?',
        message: `Your edits to ${displayName} have not been saved.`,
        confirmLabel: 'Discard',
        danger: true,
      });
      if (!discard) return;
    }
    onClose();
  }, [activeTab, dialog, displayName, editor.dirty, onClose]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Deliberately not filtered by `isEditableTarget`: the point of `Ctrl+S` is that it
      // works while the cursor is in a textarea, and a modified key cannot collide with
      // typing.
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return;
      if (activeTab !== 'configure' || picking) return;
      event.preventDefault();
      void save();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [activeTab, picking, save]);

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) void requestClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/55" data-testid="agent-lightbox-overlay" />
        <Dialog.Content asChild>
          <div
            data-testid="agent-lightbox"
            className="fixed left-1/2 top-1/2 z-[91] flex h-[min(760px,92vh)] w-[min(1080px,96vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]"
          >
            <header className="flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3">
              <AgentAvatar agent={preview} size={36} />
              <div className="min-w-0 flex-1">
                <Dialog.Title asChild>
                  <h2 className="truncate text-[15px] font-semibold">{displayName}</h2>
                </Dialog.Title>
                <Dialog.Description className="truncate text-[11.5px] text-[var(--text-3)]">
                  {agent ? `Editing ${agent.name}` : 'Create an agent'}
                </Dialog.Description>
              </div>
              {agent && (
                <button
                  type="button"
                  onClick={() => actions.chat(agent)}
                  className="inline-flex h-7 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold text-[var(--text-0)] hover:bg-[var(--bg-4)]"
                >
                  Chat
                </button>
              )}
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close"
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-1)] hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                >
                  <X size={15} />
                </button>
              </Dialog.Close>
            </header>

            {agent && !picking && (
              <div role="tablist" aria-label="Agent" className="flex gap-0.5 border-b border-[var(--border-c)] px-3">
                {(['overview', 'configure', 'runs'] as const).map((value) => (
                  <TabButton key={value} tab={value} active={activeTab === value} onSelect={onTabChange} />
                ))}
              </div>
            )}

            <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
              {picking ? (
                <AgentTemplatePicker
                  onPick={(template) => {
                    editor.applyTemplate(template);
                    setPicking(false);
                  }}
                  onScratch={() => setPicking(false)}
                />
              ) : activeTab === 'overview' && agent ? (
                <AgentOverviewTab
                  agent={agent}
                  stats={stats}
                  runs={runs}
                  actions={actions}
                  onConfigure={() => onTabChange('configure')}
                  onViewAllRuns={() => onTabChange('runs')}
                />
              ) : activeTab === 'runs' && agent ? (
                <AgentRunsTab runs={runs} stats={stats} onCancel={actions.cancel} busy={actions.busy} />
              ) : (
                <AgentConfigureTab
                  editor={editor}
                  agent={agent}
                  skills={skills}
                  workflows={workflows}
                  projects={projects}
                  associations={agentAssociations}
                />
              )}
            </div>

            {activeTab === 'configure' && !picking && (
              <footer className="flex items-center gap-2 border-t border-[var(--border-c)] px-4 py-3">
                {agent && (
                  <>
                    <FooterButton onClick={() => void actions.duplicate(agent)}>Duplicate</FooterButton>
                    <FooterButton
                      danger
                      onClick={() =>
                        void actions.remove(agent, deleteImpact(agent, agentAssociations ?? EMPTY_ASSOCIATIONS))
                      }
                    >
                      Delete
                    </FooterButton>
                  </>
                )}
                <span
                  aria-live="polite"
                  className={cn('ml-1 text-[11.5px]', editor.dirty ? 'text-[var(--amber)]' : 'text-[var(--text-3)]')}
                >
                  {editor.dirty ? '● Unsaved changes' : 'All changes saved'}
                </span>
                <button
                  type="button"
                  onClick={() => void requestClose()}
                  className="ml-auto inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] hover:bg-[var(--bg-4)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!canSave}
                  onClick={() => void save()}
                  className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {agent ? 'Save changes' : 'Create agent'}
                </button>
              </footer>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const TAB_LABELS: Partial<Record<DrawerTab, string>> = {
  overview: 'Overview',
  configure: 'Configure',
  runs: 'Runs',
};

/** A tab in the lightbox's strip. `role="tab"` rather than a styled button, so the
 *  panel's content is announced as the tab it belongs to. */
function TabButton({ tab, active, onSelect }: { tab: DrawerTab; active: boolean; onSelect: (tab: DrawerTab) => void }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={() => onSelect(tab)}
      className={cn(
        '-mb-px cursor-pointer border-x-0 border-t-0 border-b-2 bg-transparent px-3.5 py-2.5 text-[13px] font-medium transition-colors',
        active
          ? 'border-[var(--accent)] text-[var(--text-0)]'
          : 'border-transparent text-[var(--text-2)] hover:text-[var(--text-0)]',
      )}
    >
      {TAB_LABELS[tab]}
    </button>
  );
}

function FooterButton({
  children,
  onClick,
  danger,
}: {
  children: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex h-8 cursor-pointer items-center whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold transition-colors hover:bg-[var(--bg-4)]',
        danger ? 'text-[var(--red)]' : 'text-[var(--text-0)]',
      )}
    >
      {children}
    </button>
  );
}
