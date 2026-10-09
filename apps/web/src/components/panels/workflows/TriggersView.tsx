import { Field } from '@/components/ui/field';
import { useCollection } from '@/lib/queries/collections';
import { useCallback, useEffect, useState } from 'react';
import type { Webhook } from '@lofiaistudio/shared';
import { Clock, Globe, Plus } from 'lucide-react';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { generateToken } from './workflowHelpers';

interface ScheduleTask {
  id: string;
  name: string;
  workflowId?: string;
  cron: string;
  enabled: boolean;
  nextRunAt?: string;
  lastStatus?: string;
}

/** Triggers view: HTTP webhooks + schedule triggers with polling. */
export function TriggersView() {
  const { pushToast } = useOrchestrationStore();
  const { data: workflows = [] } = useCollection('workflows');
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [tasks, setTasks] = useState<ScheduleTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [formName, setFormName] = useState('');
  const [formWorkflowId, setFormWorkflowId] = useState('');

  const fetchAll = useCallback(async () => {
    try {
      const [whRes, tasksRes] = await Promise.all([
        fetch('/api/webhooks'),
        fetch('/api/tasks'),
      ]);
      if (whRes.ok) {
        const whData = await whRes.json();
        setWebhooks(whData.data ?? []);
      }
      if (tasksRes.ok) {
        const tData = await tasksRes.json();
        setTasks(tData.data ?? []);
      }
    } catch { /* ignore */ }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  // Poll tasks for schedule updates every 10s
  useEffect(() => {
    const interval = setInterval(async () => {
      try {
        const res = await fetch('/api/tasks');
        if (res.ok) {
          const d = await res.json();
          setTasks(d.data ?? []);
        }
      } catch { /* ignore */ }
    }, 10000);
    return () => clearInterval(interval);
  }, []);

  const createWebhook = useCallback(async () => {
    if (!formName || !formWorkflowId) return;
    try {
      const res = await fetch('/api/webhooks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formName,
          workflowId: formWorkflowId,
          token: generateToken(),
          enabled: true,
        }),
      });
      if (res.ok) {
        pushToast(`Webhook "${formName}" created`);
        setShowForm(false);
        setFormName('');
        setFormWorkflowId('');
        fetchAll();
      } else {
        pushToast('Failed to create webhook');
      }
    } catch {
      pushToast('Failed to create webhook');
    }
  }, [formName, formWorkflowId, pushToast, fetchAll]);

  const toggleWebhook = useCallback(async (wh: Webhook) => {
    try {
      const res = await fetch(`/api/webhooks/${wh.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...wh, enabled: !wh.enabled }),
      });
      if (res.ok) {
        setWebhooks((prev) => prev.map((w) => (w.id === wh.id ? { ...w, enabled: !wh.enabled } : w)));
      }
    } catch { /* ignore */ }
  }, []);

  const deleteWebhook = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/webhooks/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setWebhooks((prev) => prev.filter((w) => w.id !== id));
        pushToast('Webhook deleted');
      }
    } catch { /* ignore */ }
  }, [pushToast]);

  const copyUrl = (token: string) => {
    const url = `${window.location.origin}/api/webhooks/trigger/${token}`;
    navigator.clipboard.writeText(url).then(() => pushToast('Webhook URL copied')).catch(() => {});
  };

  const runningTaskCount = tasks.filter((t) => t.enabled).length;

  if (loading) {
    return <div className="orch-card" style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>Loading triggers...</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Webhooks */}
      <div className="orch-card">
        <div className="orch-card-header">
          <div className="orch-card-title"><Globe size={14} />Webhooks</div>
          <button className="orch-btn primary sm" onClick={() => setShowForm(!showForm)}>
            <Plus size={12} />{showForm ? 'Cancel' : 'Add webhook'}
          </button>
        </div>

        {showForm && (
          <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 10, borderBottom: '1px solid var(--border-c)' }}>
            <Field label="Webhook name">
              <input className="orch-input" value={formName} onChange={(e) => setFormName(e.target.value)} placeholder="e.g. GitHub push" />
            </Field>
            <Field label="Workflow">
              <select className="orch-select" value={formWorkflowId} onChange={(e) => setFormWorkflowId(e.target.value)}>
                <option value="">Select a workflow...</option>
                {workflows.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </Field>
            <div>
              <button className="orch-btn primary" onClick={createWebhook} disabled={!formName || !formWorkflowId}>
                <Plus size={12} />Create webhook
              </button>
            </div>
          </div>
        )}

        <div className="orch-list">
          {webhooks.length === 0 && (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-2)' }}>
              No webhooks configured. Create one to trigger a workflow via HTTP POST.
            </div>
          )}
          {webhooks.map((wh) => {
            const wf = workflows.find((w) => w.id === wh.workflowId);
            return (
              <div className="orch-row" key={wh.id}>
                <div className="orch-row-icon"><Globe size={14} /></div>
                <div className="orch-row-main">
                  <div className="orch-row-title">
                    {wh.name}
                    <span className={`orch-chip ${wh.enabled ? 'green' : 'amber'}`} style={{ marginLeft: 6 }}>
                      {wh.enabled ? 'active' : 'disabled'}
                    </span>
                  </div>
                  <div className="orch-row-sub">
                    Triggers: {wf?.name ?? '(deleted workflow)'}
                    {wh.lastTriggeredAt && <span>· Last triggered: {new Date(wh.lastTriggeredAt).toLocaleString()}</span>}
                  </div>
                </div>
                {wh.enabled && (
                  <button className="orch-btn xs" onClick={() => copyUrl(wh.token)} title="Copy webhook URL">
                    Copy URL
                  </button>
                )}
                <button className="orch-btn xs ghost" onClick={() => toggleWebhook(wh)}>
                  {wh.enabled ? 'Disable' : 'Enable'}
                </button>
                <button className="orch-icon-btn" title="Delete" onClick={() => deleteWebhook(wh.id)} style={{ color: 'var(--text-3)' }}>✕</button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Schedule Triggers */}
      <div className="orch-card">
        <div className="orch-card-header">
          <div className="orch-card-title"><Clock size={14} />Schedule triggers</div>
          <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
            {runningTaskCount} active · auto-refreshing
          </span>
        </div>
        <div className="orch-list">
          {tasks.length === 0 && (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-2)' }}>
              No schedule triggers configured. Create one via the Tasks panel.
            </div>
          )}
          {tasks.map((task) => {
            const wf = workflows.find((w) => w.id === task.workflowId);
            return (
              <div className="orch-row" key={task.id}>
                <div className="orch-row-icon"><Clock size={14} /></div>
                <div className="orch-row-main">
                  <div className="orch-row-title">
                    {task.name}
                    <span className={`orch-chip ${task.enabled ? 'green' : 'amber'}`} style={{ marginLeft: 6 }}>
                      {task.enabled ? 'active' : 'paused'}
                    </span>
                    {task.lastStatus && (
                      <span className={`orch-chip ${task.lastStatus === 'failed' ? 'red' : task.lastStatus === 'completed' ? 'green' : 'amber'}`} style={{ marginLeft: 4 }}>
                        {task.lastStatus}
                      </span>
                    )}
                  </div>
                  <div className="orch-row-sub">
                    <span className="orch-code">{task.cron}</span>
                    {wf?.name && <> · {wf.name}</>}
                    {task.nextRunAt && <> · Next: {new Date(task.nextRunAt).toLocaleString()}</>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}