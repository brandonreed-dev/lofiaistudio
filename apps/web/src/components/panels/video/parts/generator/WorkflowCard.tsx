import { useRef, useState } from 'react';
import { FilePlus2, Layers, Trash2 } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { useVideoStore } from '@/stores/videoStore';
import { comfyWorkflowService } from '@/lib/services/comfyWorkflowService';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { Select } from '@/components/ui/input';

/**
 * ComfyUI workflow selector for video generation.
 *
 * "Auto (built-in template)" lets the runtime pick the graph for the current
 * mode — the bundled Wan 2.2 TI2V graph, with the reference image wired into
 * `Wan22ImageToVideoLatent` for image-to-video. Otherwise the chosen workflow
 * JSON is executed with the panel's params injected by node class (frames,
 * fps, size, sampler, seed, and the model's unet/clip/vae). Imports accept
 * ComfyUI "Export (API)" and UI-format JSON.
 */
export function WorkflowCard() {
  const workflows = useVideoStore((s) => s.workflows);
  const workflowsLoading = useVideoStore((s) => s.workflowsLoading);
  const workflowsError = useVideoStore((s) => s.workflowsError);
  const selectedWorkflowId = useVideoStore((s) => s.selectedWorkflowId);
  const setSelectedWorkflowId = useVideoStore((s) => s.setSelectedWorkflowId);
  const fetchWorkflows = useVideoStore((s) => s.fetchWorkflows);
  const pushToast = useOrchestrationStore((s) => s.pushToast);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);

  const selected = workflows.find((w) => w.id === selectedWorkflowId);

  /** Deletes a Studio-managed workflow and re-syncs the dropdown. */
  const handleDeleteWorkflow = async (id: string, name: string) => {
    try {
      await comfyWorkflowService('video').remove(id);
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
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        // A parse failure is the common case (someone picked a UI screenshot, or the wrong export)
        // and V8's own message ("Unexpected token 'o', \"not json\" is not valid JSON") tells a person
        // nothing about the fix. Name the fix, and let the import API's errors keep their own words.
        throw new Error('Workflow import failed — use ComfyUI "Export (API)" or "Save" JSON.');
      }
      const name = file.name.replace(/\.json$/i, '');
      const imported = await comfyWorkflowService('video').importWorkflow(name, parsed);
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
      <div className="flex gap-1.5">
        <Select
          value={selectedWorkflowId}
          onChange={(e) => setSelectedWorkflowId(e.target.value)}
          disabled={workflowsLoading}
        >
          <option value="">Auto (built-in Wan template)</option>
          {workflows.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name} · {w.nodeCount} nodes{w.source === 'comfyui' ? ' (ComfyUI)' : ''}
            </option>
          ))}
        </Select>
        <button
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors"
          title="Import a ComfyUI workflow JSON (Export (API) or Save)"
          onClick={() => fileInputRef.current?.click()}
          disabled={importing}
        >
          <FilePlus2 size={14} /> {importing ? 'Importing…' : 'Import'}
        </button>
        <button
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors"
          title="Rescan workflow directories"
          onClick={() => void fetchWorkflows()}
        >
          <Layers size={14} />
        </button>
      </div>
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleImportFile(file);
        }}
      />
      {selected && (
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-2)]">
          <span>
            {selected.format === 'ui' ? 'UI format (converted on load)' : 'API format'} · {selected.nodeCount} nodes
          </span>
          {selected.source === 'studio' && (
            <button
              className="relative flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--red)] transition-colors hover:bg-[var(--bg-3)]"
              title="Delete this Studio-managed workflow"
              onClick={() => void handleDeleteWorkflow(selected.id, selected.name)}
            >
              <Trash2 size={11} />
            </button>
          )}
        </div>
      )}
      {selected ? (
        <span className="text-[11px] text-[var(--text-3)]">
          Panel values (frames, fps, size, sampler, seed) override the workflow's own widgets.
        </span>
      ) : null}
      {workflowsError && <span className="text-xs text-[var(--red)]">{workflowsError}</span>}
      {!workflowsError && workflows.length === 0 && !workflowsLoading && (
        <span className="text-xs text-[var(--text-2)]">
          No saved workflows found. Save one in ComfyUI or use "Export (API)" and Import it here.
        </span>
      )}
    </Field>
  );
}
