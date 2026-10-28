import { Field } from '@/components/ui/field';
import { useCollection } from '@/lib/queries/collections';
import { useCallback, useEffect, useState } from 'react';
import type { Webhook } from '@lofiaistudio/shared';
import { Clock, Globe, Plus } from 'lucide-react';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { generateToken } from './workflowHelpers';
import { api } from '@/lib/api';
import { Input, Select } from '@/components/ui/input';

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
  /** The initial read's failure. An empty list and a failed read must not look the same. */
  const [loadError, setLoadError] = useState<string | null>(null);
  /** The polling read's failure. It keeps the rows on screen and says so in the header. */
  const [pollError, setPollError] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    try {
      const [webhookList, taskList] = await Promise.all([
        api<Webhook[]>('/api/webhooks'),
        api<ScheduleTask[]>('/api/taskSchedules'),
      ]);
      setWebhooks(webhookList);
      setTasks(taskList);
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  // Poll tasks for schedule updates every 10s. A transient failure keeps the rows on
  // screen and is reported once in the header rather than toasted on every tick.
  useEffect(() => {
    const interval = setInterval(async () => {
      try {
        setTasks(await api<ScheduleTask[]>('/api/taskSchedules'));
        setPollError(null);
      } catch (error) {
        setPollError(error instanceof Error ? error.message : String(error));
      }
    }, 10000);
    return () => clearInterval(interval);
  }, []);

  const createWebhook = useCallback(async () => {
    if (!formName || !formWorkflowId) return;
    try {
      await api('/api/webhooks', {
        method: 'POST',
        body: JSON.stringify({
          name: formName,
          workflowId: formWorkflowId,
          token: generateToken(),
          enabled: true,
        }),
      });
      pushToast(`Webhook "${formName}" created`);
      setShowForm(false);
      setFormName('');
      setFormWorkflowId('');
      fetchAll();
    } catch {
      pushToast('Failed to create webhook');
    }
  }, [formName, formWorkflowId, pushToast, fetchAll]);

  const toggleWebhook = useCallback(
    async (wh: Webhook) => {
      try {
        await api(`/api/webhooks/${wh.id}`, {
          method: 'PUT',
          body: JSON.stringify({ ...wh, enabled: !wh.enabled }),
        });
        setWebhooks((prev) => prev.map((w) => (w.id === wh.id ? { ...w, enabled: !wh.enabled } : w)));
      } catch {
        // The row keeps its real state, so the switch must not look as though it moved.
        pushToast(`Could not ${wh.enabled ? 'disable' : 'enable'} "${wh.name}"`);
      }
    },
    [pushToast],
  );

  const deleteWebhook = useCallback(
    async (id: string) => {
      try {
        await api(`/api/webhooks/${id}`, { method: 'DELETE' });
        setWebhooks((prev) => prev.filter((w) => w.id !== id));
        pushToast('Webhook deleted');
      } catch {
        // Leaving the row in place *is* the report; saying nothing would make the click
        // look like it worked while the webhook stayed live.
        pushToast('Could not delete the webhook');
      }
    },
    [pushToast],
  );

  const copyUrl = (token: string) => {
    const url = `${window.location.origin}/api/webhooks/trigger/${token}`;
    navigator.clipboard
      .writeText(url)
      .then(() => pushToast('Webhook URL copied'))
      .catch(() => pushToast('Could not copy — the clipboard was refused'));
  };

  const runningTaskCount = tasks.filter((t) => t.enabled).length;

  if (loading) {
    return (
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-8 text-center text-[var(--text-2)]">
        Loading triggers...
      </div>
    );
  }

  if (loadError) {
    // A failed read and an empty list are different facts. Before this, a 500 rendered
    // "No webhooks configured", which sent the user to create a second webhook.
    return (
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-8 text-center">
        <div className="text-sm font-semibold">Could not load triggers</div>
        <div className="mt-1 text-xs text-[var(--text-2)]">{loadError}</div>
        <button
          className="mt-4 inline-flex h-8 items-center rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white"
          onClick={() => {
            setLoading(true);
            void fetchAll();
          }}
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Webhooks */}
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
        <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
            <Globe size={14} />
            Webhooks
          </div>
          <button
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-[12.5px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={() => setShowForm(!showForm)}
          >
            <Plus size={12} />
            {showForm ? 'Cancel' : 'Add webhook'}
          </button>
        </div>

        {showForm && (
          <div className="flex flex-col gap-2.5 border-b border-[var(--border-c)] p-4">
            <Field label="Webhook name">
              <Input value={formName} onChange={(e) => setFormName(e.target.value)} placeholder="e.g. GitHub push" />
            </Field>
            <Field label="Workflow">
              <Select value={formWorkflowId} onChange={(e) => setFormWorkflowId(e.target.value)}>
                <option value="">Select a workflow...</option>
                {workflows.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div>
              <button
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                onClick={createWebhook}
                disabled={!formName || !formWorkflowId}
              >
                <Plus size={12} />
                Create webhook
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-col">
          {webhooks.length === 0 && (
            <div className="p-6 text-center text-[var(--text-2)]">
              No webhooks configured. Create one to trigger a workflow via HTTP POST.
            </div>
          )}
          {webhooks.map((wh) => {
            const wf = workflows.find((w) => w.id === wh.workflowId);
            return (
              <div
                className="flex cursor-pointer items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors hover:bg-[var(--bg-2)] last:border-b-0"
                key={wh.id}
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)]">
                  <Globe size={14} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                    {wh.name}
                    <span
                      className={`${wh.enabled ? 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--green)]' : 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--amber)]'} ml-1.5`}
                    >
                      {wh.enabled ? 'active' : 'disabled'}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                    Triggers: {wf?.name ?? '(deleted workflow)'}
                    {wh.lastTriggeredAt && (
                      <span>· Last triggered: {new Date(wh.lastTriggeredAt).toLocaleString()}</span>
                    )}
                  </div>
                </div>
                {wh.enabled && (
                  <button
                    className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
                    onClick={() => copyUrl(wh.token)}
                    title="Copy webhook URL"
                  >
                    Copy URL
                  </button>
                )}
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                  onClick={() => toggleWebhook(wh)}
                >
                  {wh.enabled ? 'Disable' : 'Enable'}
                </button>
                <button
                  className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-3)] transition-colors hover:bg-[var(--bg-3)]"
                  title="Delete"
                  onClick={() => deleteWebhook(wh.id)}
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Schedule Triggers */}
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
        <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
            <Clock size={14} />
            Schedule triggers
          </div>
          <span className={`text-xs ${pollError ? 'text-[var(--amber)]' : 'text-[var(--text-2)]'}`}>
            {pollError ? 'Refresh failing — retrying' : `${runningTaskCount} active · auto-refreshing`}
          </span>
        </div>
        <div className="flex flex-col">
          {tasks.length === 0 && (
            <div className="p-6 text-center text-[var(--text-2)]">
              No schedule triggers configured. Create one in the Jobs panel.
            </div>
          )}
          {tasks.map((task) => {
            const wf = workflows.find((w) => w.id === task.workflowId);
            return (
              <div
                className="flex cursor-pointer items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors hover:bg-[var(--bg-2)] last:border-b-0"
                key={task.id}
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)]">
                  <Clock size={14} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                    {task.name}
                    <span
                      className={`${task.enabled ? 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--green)]' : 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--amber)]'} ml-1.5`}
                    >
                      {task.enabled ? 'active' : 'paused'}
                    </span>
                    {task.lastStatus && (
                      <span
                        className={`${task.lastStatus === 'failed' ? 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--red)]' : task.lastStatus === 'completed' ? 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--green)]' : 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--amber)]'} ml-1`}
                      >
                        {task.lastStatus}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                    <span className="rounded-[3px] bg-[var(--bg-3)] px-1.5 py-px font-mono text-[11px] text-[var(--text-1)]">
                      {task.cron}
                    </span>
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
