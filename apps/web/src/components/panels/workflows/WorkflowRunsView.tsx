import { Field } from '@/components/ui/field';
import { refreshCollections } from '@/lib/queries/collections';
import { useWorkflowRuns } from '@/lib/queries/collections';
import { useEffect, useState } from 'react';
import type { WorkflowRun } from '@lofiaistudio/shared';
import { Play } from 'lucide-react';

/** Run-history list with auto-refresh polling and a selectable detail pane. */
export function RunListWithPolling() {
  const { data: workflowRuns = [] } = useWorkflowRuns();
  const [selectedRun, setSelectedRun] = useState<WorkflowRun | null>(null);

  // Poll every 5 seconds while the runs tab is active
  useEffect(() => {
    const interval = setInterval(() => void refreshCollections(), 5000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="orch-grid" style={{ gridTemplateColumns: selectedRun ? '1fr 320px' : '1fr', gap: 14 }}>
      <div className="orch-card">
        <div className="orch-card-header">
          <div className="orch-card-title">Run history</div>
          <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
            {workflowRuns.length} total · auto-refreshing
          </span>
        </div>
        <div className="orch-list">
          {workflowRuns.length === 0 && (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>No runs yet. Click "Run" in the editor to start one.</div>
          )}
          {workflowRuns.map((run) => (
            <div
              className="orch-row"
              key={run.id}
              onClick={() => setSelectedRun(selectedRun?.id === run.id ? null : run)}
              style={selectedRun?.id === run.id ? { background: 'var(--bg-3)' } : undefined}
            >
              <div className="orch-row-icon"><Play size={14} /></div>
              <div className="orch-row-main">
                <div className="orch-row-title">
                  {run.workflowName}
                  <span className={`orch-chip ${run.status === 'failed' ? 'red' : run.status === 'completed' ? 'green' : 'amber'}`} style={{ marginLeft: 6 }}>{run.status}</span>
                </div>
                <div className="orch-row-sub">{run.error ?? `Triggered by ${run.trigger}`}</div>
              </div>
              <div className="orch-row-meta">{new Date(run.startedAt).toLocaleString()}</div>
            </div>
          ))}
        </div>
      </div>

      {selectedRun && (
        <div className="orch-card" style={{ height: 'fit-content' }}>
          <div className="orch-card-header">
            <div className="orch-card-title">Run details</div>
            <span className={`orch-chip ${selectedRun.status === 'failed' ? 'red' : selectedRun.status === 'completed' ? 'green' : 'amber'}`}>
              {selectedRun.status}
            </span>
          </div>
          <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Field label="Workflow">
              <input className="orch-input" value={selectedRun.workflowName} readOnly />
            </Field>
            <Field label="Trigger">
              <input className="orch-input" value={selectedRun.trigger} readOnly />
            </Field>
            <Field label="Started">
              <input className="orch-input" value={new Date(selectedRun.startedAt).toLocaleString()} readOnly />
            </Field>
            {selectedRun.completedAt && (
              <Field label="Completed">
                <input className="orch-input" value={new Date(selectedRun.completedAt).toLocaleString()} readOnly />
              </Field>
            )}
            {selectedRun.error && (
              <Field label="Error">
                <textarea className="orch-textarea" rows={3} value={selectedRun.error} readOnly style={{ color: 'var(--red)' }} />
              </Field>
            )}
            {selectedRun.output && Object.keys(selectedRun.output).length > 0 && (
              <Field label="Output">
                <textarea
                  className="orch-textarea"
                  rows={8}
                  value={JSON.stringify(selectedRun.output, null, 2)}
                  readOnly
                  style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
                />
              </Field>
            )}
          </div>
        </div>
      )}
    </div>
  );
}