import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppDialog } from '@/components/ui/dialog';
import { ErrorState } from '@/components/ui/feedback';
import { useCodeStore } from '@/stores/codeStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useWorkflowsStore } from '@/stores/workflowsStore';
import { pathForView } from '@/routes/routePaths';
import { ModelParamsDrawer } from '@/components/panels/shared/params/ModelParamsDrawer';
import { TextModelParams } from '@/components/panels/shared/params/TextModelParams';
import type { CodeEditorHandle } from './CodeEditor';
import { useCodeBuffers } from './hooks/useCodeBuffers';
import { useCodeHotkeys } from './hooks/useCodeHotkeys';
import { useCodeWorkspace } from './hooks/useCodeWorkspace';
import { CodeHeader } from './parts/CodeHeader';
import { CodeRightPanel } from './parts/aside/CodeRightPanel';
import { CodeProblemsPanel } from './parts/editor/CodeProblemsPanel';
import { CodeQuickOpen } from './parts/editor/CodeQuickOpen';
import { CodeStatusBar } from './parts/editor/CodeStatusBar';
import { CodeSurface } from './parts/editor/CodeSurface';
import { CodeTabs } from './parts/editor/CodeTabs';
import { CodeToolbar } from './parts/editor/CodeToolbar';
import { CodeExplorer } from './parts/explorer/CodeExplorer';

/**
 * Code panel root.
 *
 * Deliberately thin (`docs/panel-refactor-pattern.md`): the header, the explorer, the
 * editor parts and the right-hand panel each read what they need from `useCodeStore`,
 * and only what genuinely crosses them lives here — the editor handle that the toolbar,
 * the assistant and the Problems panel all drive, the Quick open flag, and the shared
 * parameters drawer.
 *
 * The dialogs are here because the actions that raise them (closing a modified buffer,
 * deleting a file) are reachable from the tab strip and the explorer, so they are owned
 * by the one component that renders both.
 */
export function CodePanel() {
  const connected = useCodeStore((s) => s.connected);
  const lastError = useCodeStore((s) => s.lastError);
  const loadWorkspace = useCodeStore((s) => s.loadWorkspace);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const requestImport = useWorkflowsStore((s) => s.requestImport);
  const navigate = useNavigate();

  const dialog = useAppDialog();
  const { reload } = useCodeWorkspace();
  const actions = useCodeBuffers(dialog);

  const editorRef = useRef<CodeEditorHandle>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [showParams, setShowParams] = useState(false);

  useCodeHotkeys({
    editorRef,
    onQuickOpen: () => setQuickOpen(true),
    onSave: () => void actions.saveActive(),
    onEscape: () => {
      if (quickOpen) {
        setQuickOpen(false);
        return;
      }
      if (showParams) setShowParams(false);
    },
  });

  const handleImportToWorkflows = (name: string, text: string) => {
    requestImport({ name, text });
    pushToast(`Importing ${name} into Workflows…`);
    navigate(pathForView('workflows'));
  };

  return (
    <div className="mx-auto flex h-[calc(100vh-150px)] max-w-[1600px] flex-col px-7 pb-6 pt-6">
      <CodeHeader onQuickOpen={() => setQuickOpen(true)} />

      {!connected && lastError ? (
        <ErrorState title="Workspace unavailable" message={lastError} onRetry={() => void loadWorkspace()} />
      ) : (
        <div className="relative flex min-h-0 flex-1 gap-3.5">
          <CodeExplorer actions={actions} onReload={reload} />

          <main className="flex min-h-0 min-w-0 flex-1 flex-col rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
            <CodeTabs actions={actions} />
            <CodeToolbar
              onFind={() => editorRef.current?.openSearch()}
              onSave={() => void actions.saveActive()}
              onImportToWorkflows={handleImportToWorkflows}
            />
            <CodeSurface editorRef={editorRef} />
            <CodeProblemsPanel editorRef={editorRef} />
            <CodeStatusBar />
          </main>

          <CodeRightPanel editorRef={editorRef} onOpenParams={() => setShowParams(true)} />

          {showParams && (
            <ModelParamsDrawer label="Model & parameters" onClose={() => setShowParams(false)}>
              <p className="mb-3 text-[12px] text-[var(--text-2)]">
                Used by the assistant for questions about the open file.
              </p>
              <TextModelParams />
            </ModelParamsDrawer>
          )}
        </div>
      )}

      <CodeQuickOpen open={quickOpen} onClose={() => setQuickOpen(false)} />
      {dialog.dialog}
    </div>
  );
}
