import { Field } from '@/components/ui/field';
import { useCallback, useEffect, useState } from 'react';
import type { WorkflowVersion } from '@lofiaistudio/shared';
import { Clock, Plus, Save } from 'lucide-react';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/** Version-history view for a single workflow: list, snapshot, restore. */
export function VersionsView({ workflowId }: { workflowId: string }) {
  const { pushToast } = useOrchestrationStore();
  const [versions, setVersions] = useState<WorkflowVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [showSnapshotForm, setShowSnapshotForm] = useState(false);

  const fetchVersions = useCallback(async () => {
    try {
      const res = await fetch(`/api/workflows/${workflowId}/versions`);
      if (res.ok) {
        const data = await res.json();
        setVersions(data.data ?? []);
      }
    } catch { /* ignore */ }
    setLoading(false);
  }, [workflowId]);

  useEffect(() => {
    setLoading(true);
    fetchVersions();
  }, [fetchVersions]);

  const snapshot = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/workflows/${workflowId}/versions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: message || undefined }),
      });
      if (res.ok) {
        pushToast('Version snapshot saved');
        setShowSnapshotForm(false);
        setMessage('');
        fetchVersions();
      } else {
        pushToast('Failed to create snapshot');
      }
    } catch {
      pushToast('Failed to create snapshot');
    }
    setSaving(false);
  }, [workflowId, message, saving, pushToast, fetchVersions]);

  const restore = useCallback(async (versionId: string, versionNumber: number) => {
    try {
      const res = await fetch(`/api/workflows/${workflowId}/versions/${versionId}/restore`, {
        method: 'POST',
      });
      if (res.ok) {
        pushToast(`Restored to v${versionNumber}`);
      } else {
        pushToast('Failed to restore version');
      }
    } catch {
      pushToast('Failed to restore version');
    }
  }, [workflowId, pushToast]);

  if (loading) {
    return <div className="orch-card" style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>Loading versions...</div>;
  }

  return (
    <div className="orch-card">
      <div className="orch-card-header">
        <div className="orch-card-title"><Clock size={14} />Version history</div>
        <button className="orch-btn primary sm" onClick={() => setShowSnapshotForm(!showSnapshotForm)}>
          <Plus size={12} />{showSnapshotForm ? 'Cancel' : 'Snapshot'}
        </button>
      </div>

      {showSnapshotForm && (
        <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 10, borderBottom: '1px solid var(--border-c)' }}>
          <Field label="Message (optional)">
            <input
              className="orch-input"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="e.g. Added image gen node"
            />
          </Field>
          <div>
            <button className="orch-btn primary" onClick={snapshot} disabled={saving}>
              <Save size={12} />{saving ? 'Saving...' : 'Save snapshot'}
            </button>
          </div>
        </div>
      )}

      <div className="orch-list">
        {versions.length === 0 && (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-2)' }}>
            No versions saved. Click "Snapshot" to save the current state of this workflow.
          </div>
        )}
        {versions.map((v, index) => (
          <div className="orch-row" key={v.id}>
            <div className="orch-row-icon"><Clock size={14} /></div>
            <div className="orch-row-main">
              <div className="orch-row-title">
                v{v.versionNumber ?? v.version}
                {index === 0 && <span className="orch-chip green" style={{ marginLeft: 6 }}>latest</span>}
              </div>
              <div className="orch-row-sub">
                {new Date(v.createdAt).toLocaleString()}
                {v.message && <span> · {v.message}</span>}
              </div>
            </div>
            <button
              className="orch-btn xs"
              onClick={() => restore(v.id, v.versionNumber ?? v.version)}
              title="Restore this version"
            >
              Restore
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}