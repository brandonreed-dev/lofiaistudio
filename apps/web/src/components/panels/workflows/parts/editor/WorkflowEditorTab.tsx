import { useCallback, useEffect, useState } from 'react';
import type { Workflow as WorkflowType, WorkflowRun } from '@lofiaistudio/shared';
import type { Edge, Node } from '@xyflow/react';
import { updateEntity } from '@/lib/queries/collections';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useWorkflowEditor } from '../../hooks/useWorkflowEditor';
import type { EditorSelection } from '../../types';
import { EditorToolbar } from './EditorToolbar';
import { InspectorPanel } from './InspectorPanel';
import { WorkflowCanvas } from './WorkflowCanvas';

interface WorkflowEditorTabProps {
  workflow: WorkflowType;
  /** The newest run for this workflow, from the runs query. */
  latestRun: WorkflowRun | null;
  onSave: (workflow: WorkflowType, nodes: Node[], edges: Edge[]) => Promise<void>;
}

/**
 * The Editor tab: the toolbar row over the canvas stage.
 *
 * The tab owns only what the canvas and the inspector must agree on — whether the
 * inspector is open and whether the log drawer is open. The graph, the selection
 * and the run state come from {@link useWorkflowEditor}; rename and the Active
 * switch write straight through `updateEntity`, so they are not prop-drilled from
 * the panel root. Export lives in the panel header, which already offers it.
 */
export function WorkflowEditorTab({ workflow, latestRun, onSave }: WorkflowEditorTabProps) {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const editor = useWorkflowEditor({ workflow, latestRun, onSave });
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);

  // The inspector follows the selection: deleting the node it was showing, or
  // clicking the pane, closes it rather than leaving an empty panel behind.
  useEffect(() => {
    if (!editor.selection) setInspectorOpen(false);
  }, [editor.selection]);

  const handleSelectionChange = useCallback(
    (selection: EditorSelection) => {
      if (selection?.kind === 'node') {
        editor.selectNode(selection.id);
        setInspectorOpen(true);
      } else if (selection?.kind === 'edge') {
        editor.selectEdge(selection.id);
        setInspectorOpen(false);
      } else {
        editor.clearSelection();
        setInspectorOpen(false);
      }
    },
    [editor],
  );

  const handleRename = useCallback(
    async (name: string) => {
      try {
        await updateEntity('workflows', workflow.id, { name });
      } catch {
        pushToast('Failed to rename workflow');
      }
    },
    [pushToast, workflow.id],
  );

  const handleToggleEnabled = useCallback(
    async (enabled: boolean) => {
      try {
        await updateEntity('workflows', workflow.id, { enabled });
        pushToast(enabled ? 'Workflow activated' : 'Workflow deactivated');
      } catch {
        pushToast('Failed to update workflow');
      }
    },
    [pushToast, workflow.id],
  );

  return (
    <div className="flex h-[calc(100vh-240px)] min-h-[520px] flex-col overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
      <EditorToolbar
        name={workflow.name}
        enabled={workflow.enabled}
        dirty={editor.dirty}
        saving={editor.saving}
        onRename={(name) => void handleRename(name)}
        onToggleEnabled={(enabled) => void handleToggleEnabled(enabled)}
        onSave={() => void editor.save()}
      />

      <div className="flex min-h-0 flex-1 gap-3.5 p-3.5">
        <WorkflowCanvas
          editor={editor}
          onSelectionChange={handleSelectionChange}
          logsOpen={logsOpen}
          onToggleLogs={() => setLogsOpen((open) => !open)}
        >
          {inspectorOpen && editor.selection?.kind === 'node' && (
            <div className="absolute bottom-3.5 right-3.5 top-3.5 z-10 flex">
              <InspectorPanel
                workflow={workflow}
                editor={editor}
                onClose={() => {
                  editor.clearSelection();
                  setInspectorOpen(false);
                }}
              />
            </div>
          )}
        </WorkflowCanvas>
      </div>
    </div>
  );
}
