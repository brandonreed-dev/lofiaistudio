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
    } catch {
      /* ignore */
    }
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

  const restore = useCallback(
    async (versionId: string, versionNumber: number) => {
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
    },
    [workflowId, pushToast],
  );

  if (loading) {
    return (
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-8 text-center text-[var(--text-2)]">
        Loading versions...
      </div>
    );
  }

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          <Clock size={14} />
          Version history
        </div>
        <button
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-[12.5px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
          onClick={() => setShowSnapshotForm(!showSnapshotForm)}
        >
          <Plus size={12} />
          {showSnapshotForm ? 'Cancel' : 'Snapshot'}
        </button>
      </div>

      {showSnapshotForm && (
        <div className="flex flex-col gap-2.5 border-b border-[var(--border-c)] p-4">
          <Field label="Message (optional)">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="e.g. Added image gen node"
            />
          </Field>
          <div>
            <button
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
              onClick={snapshot}
              disabled={saving}
            >
              <Save size={12} />
              {saving ? 'Saving...' : 'Save snapshot'}
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-col">
        {versions.length === 0 && (
          <div className="p-6 text-center text-[var(--text-2)]">
            No versions saved. Click "Snapshot" to save the current state of this workflow.
          </div>
        )}
        {versions.map((v, index) => (
          <div
            className="flex cursor-pointer items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors hover:bg-[var(--bg-2)] last:border-b-0"
            key={v.id}
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)]">
              <Clock size={14} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                v{v.versionNumber}
                {index === 0 && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--green)] ml-1.5">
                    latest
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                {new Date(v.createdAt).toLocaleString()}
                {v.message && <span> · {v.message}</span>}
              </div>
            </div>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
              onClick={() => restore(v.id, v.versionNumber)}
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
