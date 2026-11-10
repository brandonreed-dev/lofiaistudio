import { useCallback, useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useAppDialog } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useOrchestrationStore, type DrawerTab } from '@/stores/orchestrationStore';
import { EDITOR_TAB_LABELS, KIND_CAPABILITIES, KIND_META, rowColour } from '../../integrationCatalog';
import { integrationCopyPayload } from '../../integrationEditorHelpers';
import { rowById } from '../../integrationHelpers';
import { useIntegrationActions } from '../../hooks/useIntegrationActions';
import { useIntegrationDraft } from '../../hooks/useIntegrationDraft';
import { useIntegrationSources } from '../../hooks/useIntegrationSources';
import { IntegrationIconTile } from '../shared/IntegrationBadges';
import { IntegrationCraftTab } from './IntegrationCraftTab';
import { IntegrationCredentialsTab } from './IntegrationCredentialsTab';
import { IntegrationPreviewRail } from './IntegrationPreviewRail';
import { IntegrationSourcePicker } from './IntegrationSourcePicker';
import { IntegrationSyncTab } from './IntegrationSyncTab';
import type { IntegrationEditorTab, IntegrationSourceRecord } from '../../types';

/**
 * The integration editor, as the mock's lightbox.
 *
 * One surface for **every** kind, routed through `openDrawer('integration', rowId,
 * tab)` — the same mechanism the Agents panel uses, and `QuickDrawer` delegates this
 * kind to it, so the Tasks board's "Connect", the command palette, the quick-create
 * type select and this panel's own buttons all land here.
 *
 * Two rules the shell owns, so the tabs do not each reinvent them:
 *
 * - **It is honest about what it is.** A kind with real fields gets a form and a
 *   Save; a kind without gets the same shell as a read-only inspector and a footer
 *   that says why. The second tab exists only where real sync/relay fields do.
 * - **Closing is guarded.** A dirty draft asks before it throws work away, and every
 *   way out (Escape, overlay, ✕, Cancel) goes through the same path. `Ctrl+S` saves.
 *
 * `rowId` is an integration **row id** (`'cloud:openai'`), not a collection id —
 * these rows are derived from six sources. A `null` row id opens the source picker.
 */
export function IntegrationLightbox({
  rowId,
  tab,
  onTabChange,
  onClose,
}: {
  rowId: string | null;
  tab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  onClose: () => void;
}) {
  const dialog = useAppDialog();
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const actions = useIntegrationActions();
  const { directory, loading } = useIntegrationSources();
  const [picked, setPicked] = useState<IntegrationSourceRecord | null>(null);
  const [removing, setRemoving] = useState(false);

  const row = rowId ? rowById(directory.rows, rowId) : undefined;
  const record = picked ?? (rowId ? directory.records[rowId] : undefined);
  const editor = useIntegrationDraft(record);

  // A row that has gone (removed elsewhere, or a source that failed to load) closes
  // the editor rather than leaving a blank shell behind.
  useEffect(() => {
    if (!rowId || record || loading) return;
    onClose();
  }, [loading, onClose, record, rowId]);

  const kind = record?.kind;
  const capabilities = kind ? KIND_CAPABILITIES[kind] : undefined;
  const tabs = capabilities?.tabs ?? [];
  const requested = tab === 'sync' || tab === 'tools' ? tab : 'credentials';
  const activeTab: IntegrationEditorTab = tabs.includes(requested) ? requested : (tabs[0] ?? 'credentials');

  const displayName =
    row?.name ??
    (record?.kind === 'cloud'
      ? record.provider.name
      : record?.kind === 'third-party'
        ? editor.draft.name.trim() || 'New integration'
        : 'Integration');

  const canSave = Boolean(record) && Boolean(capabilities?.editable) && !editor.problem && !editor.saving;

  const save = useCallback(async () => {
    const saved = await editor.save();
    if (saved) onClose();
  }, [editor, onClose]);

  const requestClose = useCallback(async () => {
    if (editor.dirty) {
      const discard = await dialog.confirm({
        title: 'Discard changes?',
        message: `Your edits to ${displayName} have not been saved.`,
        confirmLabel: 'Discard',
        danger: true,
      });
      if (!discard) return;
    }
    onClose();
  }, [dialog, displayName, editor.dirty, onClose]);

  const copyConfig = useCallback(async () => {
    if (!record) return;
    const payload = JSON.stringify(integrationCopyPayload(record), null, 2);
    try {
      await navigator.clipboard.writeText(payload);
      pushToast('Copied the config (secrets omitted)');
    } catch {
      pushToast('Could not reach the clipboard');
    }
  }, [pushToast, record]);

  const remove = useCallback(async () => {
    if (!row) return;
    const confirmed = await dialog.confirm({
      title: row.kind === 'cloud' ? `Remove the ${row.name} key?` : `Remove ${row.name}?`,
      message:
        row.kind === 'cloud'
          ? 'The stored API key is deleted. Requests that used this provider will fail until a new key is added.'
          : 'This deletes the record. Anything referencing it keeps its own copy.',
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!confirmed) return;
    setRemoving(true);
    await actions.remove(row);
    setRemoving(false);
    onClose();
  }, [actions, dialog, onClose, row]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Deliberately not filtered by `isEditableTarget`: the point of Ctrl+S is that
      // it works while the cursor is in a field.
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return;
      if (!canSave) return;
      event.preventDefault();
      void save();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [canSave, save]);

  const headerIcon = record?.kind === 'cloud' ? 'cloud' : kind ? KIND_META[kind].icon : 'plug';
  const headerColour = row ? rowColour(row) : kind ? KIND_META[kind].colour : '#6d4aff';

  return (
    <>
      <Dialog.Root
        open
        onOpenChange={(open) => {
          if (!open) void requestClose();
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/55" data-testid="integration-lightbox-overlay" />
          <Dialog.Content asChild>
            <div
              data-testid="integration-lightbox"
              className="fixed top-1/2 left-1/2 z-[91] flex h-[min(760px,92vh)] w-[min(880px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]"
            >
              <header className="flex items-center gap-3 border-b border-[var(--border-c)] px-5 py-3.5">
                <IntegrationIconTile icon={headerIcon} colour={headerColour} size={36} />
                <div className="min-w-0 flex-1">
                  <Dialog.Title asChild>
                    <h2 className="truncate text-[15px] font-semibold">{displayName}</h2>
                  </Dialog.Title>
                  <Dialog.Description className="truncate text-[11.5px] text-[var(--text-3)]">
                    {kind ? KIND_META[kind].label : 'Choose what to connect'}
                  </Dialog.Description>
                </div>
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

              {record && tabs.length > 0 && (
                <div
                  role="tablist"
                  aria-label="Integration"
                  className="flex gap-0.5 border-b border-[var(--border-c)] px-4"
                >
                  {tabs.map((value) => (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === value}
                      onClick={() => onTabChange(value)}
                      className={cn(
                        '-mb-px cursor-pointer border-x-0 border-t-0 border-b-2 bg-transparent px-3.5 py-2.5 text-[13px] font-medium transition-colors',
                        activeTab === value
                          ? 'border-[var(--accent)] text-[var(--text-0)]'
                          : 'border-transparent text-[var(--text-2)] hover:text-[var(--text-0)]',
                      )}
                    >
                      {EDITOR_TAB_LABELS[value]}
                    </button>
                  ))}
                </div>
              )}

              <div role="tabpanel" className="flex min-h-0 flex-1">
                {loading ? (
                  <p className="m-auto text-[13px] text-[var(--text-2)]">Loading integrations…</p>
                ) : !record ? (
                  <IntegrationSourcePicker rows={directory.rows} onPick={setPicked} />
                ) : (
                  <>
                    <div className="min-h-0 flex-1 overflow-auto px-6 py-5">
                      {activeTab === 'sync' ? (
                        <IntegrationSyncTab record={record} draft={editor.draft} patch={editor.patch} />
                      ) : activeTab === 'tools' ? (
                        <IntegrationCraftTab record={record} draft={editor.draft} patch={editor.patch} />
                      ) : (
                        <IntegrationCredentialsTab
                          record={record}
                          {...(row ? { row } : {})}
                          draft={editor.draft}
                          patch={editor.patch}
                          patchAccount={editor.patchAccount}
                        />
                      )}
                    </div>
                    <IntegrationPreviewRail
                      record={record}
                      row={row}
                      removing={removing}
                      onRemove={() => void remove()}
                    />
                  </>
                )}
              </div>

              {record && (
                <footer className="flex items-center gap-2 border-t border-[var(--border-c)] px-5 py-3.5">
                  <button
                    type="button"
                    onClick={() => void copyConfig()}
                    className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)]"
                  >
                    Copy config JSON
                  </button>
                  <span aria-live="polite" className="ml-1 text-[11.5px]">
                    {editor.problem ? (
                      <span className="text-[var(--amber)]">{editor.problem}</span>
                    ) : capabilities?.editable ? (
                      <span className={editor.dirty ? 'text-[var(--amber)]' : 'text-[var(--text-3)]'}>
                        {editor.dirty ? '● Unsaved changes' : 'All changes saved'}
                      </span>
                    ) : (
                      <span className="text-[var(--text-3)]">Read-only: this source has no field to edit here.</span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => void requestClose()}
                    className="ml-auto inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!canSave}
                    onClick={() => void save()}
                    title={canSave ? undefined : 'This source has no editable field.'}
                    className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {record.kind === 'third-party' && !record.integration.id ? 'Create integration' : 'Save changes'}
                  </button>
                </footer>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {/* The discard guard's own dialog. `useAppDialog` returns the element rather than
          portalling it itself, so an owner that forgets this line can never show the
          confirmation it awaits — the promise simply never resolves. */}
      {dialog.dialog}
    </>
  );
}
