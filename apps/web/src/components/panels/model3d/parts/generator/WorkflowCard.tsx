import { useRef, useState } from 'react';
import { FilePlus2, Layers, Trash2 } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { useModel3DStore } from '@/stores/model3dStore';
import { comfyWorkflowService } from '@/lib/services/comfyWorkflowService';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * ComfyUI workflow selector for 3D generation.
 *
 * "Auto (built-in template)" lets the runtime pick the graph for the selected
 * model (Hunyuan3D image-only checkpoint → bundled Hunyuan graph); otherwise
 * the chosen workflow JSON is executed with the panel's params injected by
 * node class. Imports accept ComfyUI "Export (API)" and UI-format JSON.
 */
export function WorkflowCard() {
  const workflows = useModel3DStore((s) => s.workflows);
  const workflowsLoading = useModel3DStore((s) => s.workflowsLoading);
  const workflowsError = useModel3DStore((s) => s.workflowsError);
  const selectedWorkflowId = useModel3DStore((s) => s.selectedWorkflowId);
  const setSelectedWorkflowId = useModel3DStore((s) => s.setSelectedWorkflowId);
  const fetchWorkflows = useModel3DStore((s) => s.fetchWorkflows);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);

  const selected = workflows.find((w) => w.id === selectedWorkflowId);

  /** Deletes a Studio-managed workflow and re-syncs the dropdown. */
  const handleDeleteWorkflow = async (id: string, name: string) => {
    try {
      await comfyWorkflowService('3d').remove(id);
      setSelectedWorkflowId('');
      await fetchWorkflows();
      pushToast(`Deleted workflow "${name}"`);
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Delete failed');
    }
  };

  const handleImportFile = async (file: File) => {
    setImporting(true);
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const name = file.name.replace(/\.json$/i, '');
      const imported = await comfyWorkflowService('3d').importWorkflow(name, parsed);
      await fetchWorkflows();
      setSelectedWorkflowId(imported.id);
      pushToast(`Imported workflow "${imported.name}" (${imported.nodeCount} nodes)`);
    } catch (error) {
      pushToast(
        error instanceof Error ? error.message : 'Workflow import failed — use ComfyUI "Export (API)" or "Save" JSON.',
      );
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <Field label="ComfyUI Workflow">
      <div style={{ display: 'flex', gap: 6 }}>
        <select
          className="orch-select"
          value={selectedWorkflowId}
          onChange={(e) => setSelectedWorkflowId(e.target.value)}
          style={{ flex: 1 }}
          disabled={workflowsLoading}
        >
          <option value="">Auto (built-in template)</option>
          {workflows.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name} · {w.nodeCount} nodes{w.source === 'comfyui' ? ' (ComfyUI)' : ''}
            </option>
          ))}
        </select>
        <button
          className="orch-btn sm"
          title="Import a ComfyUI workflow JSON (Export (API) or Save)"
          onClick={() => fileInputRef.current?.click()}
          disabled={importing}
        >
          <FilePlus2 size={14} /> {importing ? 'Importing…' : 'Import'}
        </button>
        <button className="orch-btn sm" title="Rescan workflow directories" onClick={() => void fetchWorkflows()}>
          <Layers size={14} />
        </button>
      </div>
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleImportFile(file);
        }}
      />
      {selected && (
        <div style={{ fontSize: 11, color: 'var(--text-2)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <span>
            {selected.format === 'ui' ? 'UI format (converted on load)' : 'API format'} · {selected.nodeCount} nodes
          </span>
          {selected.source === 'studio' && (
            <button
              className="orch-icon-btn"
              title="Delete this Studio-managed workflow"
              style={{ width: 18, height: 18, color: 'var(--red)' }}
              onClick={() => void handleDeleteWorkflow(selected.id, selected.name)}
            >
              <Trash2 size={11} />
            </button>
          )}
        </div>
      )}
      {workflowsError && (
        <span style={{ fontSize: 12, color: 'var(--red)' }}>{workflowsError}</span>
      )}
      {!workflowsError && workflows.length === 0 && !workflowsLoading && (
        <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
          No saved workflows found. Save one in ComfyUI or use "Export (API)" and Import it here.
        </span>
      )}
    </Field>
  );
}
