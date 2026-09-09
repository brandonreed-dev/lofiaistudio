import { useState } from 'react';
import { Workflow } from 'lucide-react';
import { useImageStore } from '@/stores/imageStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useImageWorkflows } from '../../hooks/useImageWorkflows';

/** Workflow selector: run through a saved workflow or direct generation. */
export function WorkflowSelector() {
  const selectedWorkflowId = useImageStore((s) => s.selectedWorkflowId);
  const setSelectedWorkflowId = useImageStore((s) => s.setSelectedWorkflowId);
  const workflows = useOrchestrationStore((s) => s.workflows);
  const imageWorkflows = useImageWorkflows();

  const [open, setOpen] = useState(false);

  return (
    <div className="orch-card" style={{ padding: '8px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 500 }}>Workflow:</span>
        <div style={{ position: 'relative' }}>
          <button
            className="orch-btn xs"
            onClick={() => setOpen(!open)}
            style={{ minWidth: 140, justifyContent: 'space-between' }}
          >
            <span>{selectedWorkflowId ? (workflows.find((w) => w.id === selectedWorkflowId)?.name ?? 'Unknown') : 'Default (Direct)'}</span>
            <span style={{ fontSize: 10, marginLeft: 6 }}>▼</span>
          </button>
          {open && (
            <div style={{ position: 'absolute', top: '100%', left: 0, zIndex: 20, minWidth: 240, background: 'var(--bg-1)', border: '1px solid var(--border-c)', borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.2)', padding: 4, marginTop: 4 }}>
              <div
                className="orch-row"
                style={{ padding: '6px 8px', fontSize: 13, cursor: 'pointer', borderRadius: 4 }}
                onClick={() => { setSelectedWorkflowId(null); setOpen(false); }}
              >
                <Workflow size={14} /><span style={{ marginLeft: 6 }}>Default (Direct)</span>
              </div>
              {imageWorkflows.map((wf) => (
                <div
                  key={wf.id}
                  className="orch-row"
                  style={{ padding: '6px 8px', fontSize: 13, cursor: 'pointer', borderRadius: 4 }}
                  onClick={() => { setSelectedWorkflowId(wf.id); setOpen(false); }}
                >
                  <Workflow size={14} /><div style={{ marginLeft: 6, flex: 1 }}><div>{wf.name}</div><div style={{ fontSize: 11, color: 'var(--text-2)' }}>{wf.description.slice(0, 50)}</div></div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
