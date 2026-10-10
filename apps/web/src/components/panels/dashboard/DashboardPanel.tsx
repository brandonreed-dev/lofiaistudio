import { EmptyState, relativeTime } from '@/components/ui/feedback';
import { useMemo, useState } from 'react';
import { useAppStore } from '@/stores';
import { useAuthStore } from '@/stores/authStore';
import { useConnectRuntimes, useRuntimes } from '@/lib/queries/runtimes';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useDashboardSummary } from '@/lib/queries/orchestration';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronsRight,
  Clock,
  Cloud,
  Cpu,
  Image as ImageIcon,
  MessageSquare,
  PlayCircle,
  RefreshCw,
  Users,
  Video,
  Workflow,
  Wrench,
  Zap,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { pathForView } from '@/routes/routePaths';

const TIME_RANGES = ['Today', '7d', '30d', '90d'] as const;

export function DashboardPanel() {
  const [range, setRange] = useState<(typeof TIME_RANGES)[number]>('7d');
  const { executionMode } = useAppStore();
  const navigate = useNavigate();
  const { data: runtimes = [] } = useRuntimes();
  const { mutate: connectRuntimes } = useConnectRuntimes();
  const { openDrawer } = useOrchestrationStore();
  const { data: summary, refetch: refreshSummary } = useDashboardSummary();
  const user = useAuthStore((s) => s.user);

  const recentRuns = summary?.recentRuns ?? [];
  const activity = summary?.activity ?? [];

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 5) return 'Working late';
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  }, []);

  // `user` is null when the Studio runs without accounts (the default local mode),
  // so the greeting has to stand on its own without a name.
  const firstName = user?.name?.trim().split(/\s+/)[0] ?? '';

  const connected = summary?.runtimes.connected ?? runtimes.filter((runtime) => runtime.connected).length;
  const totalRuntimes = summary?.runtimes.total ?? runtimes.length;
  const modelCount = summary?.runtimes.models ?? runtimes.reduce((sum, runtime) => sum + runtime.models.length, 0);
  const nextTask = summary?.tasks.nextRunAt ? relativeTime(summary.tasks.nextRunAt) : 'not scheduled';

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <div className="mb-[18px] flex items-center gap-3 rounded-[10px] border border-[rgba(124,92,255,0.25)] bg-gradient-to-r from-[rgba(124,92,255,0.08)] to-[rgba(0,212,255,0.04)] px-3.5 py-2.5 text-[13px]">
        <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[rgba(124,92,255,0.15)] text-[var(--accent)] [&>svg]:h-3.5 [&>svg]:w-3.5">
          <CheckCircle2 />
        </div>
        <div className="flex-1">
          <strong>{executionMode === 'local' ? 'Local-first mode active.' : 'Cloud burst mode active.'}</strong>{' '}
          {executionMode === 'local'
            ? `${connected}/${totalRuntimes || 0} runtimes online. No automatic cloud fallback.`
            : 'Routing inference through configured cloud providers.'}
        </div>
        <button
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={() => navigate(pathForView('servers'))}
        >
          Runtime hub
        </button>
      </div>

      <div className="mb-[22px] flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">
            {greeting}
            {firstName ? `, ${firstName}` : ''}
          </h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            Your local studio has {connected} runtime{connected === 1 ? '' : 's'} online, {modelCount} discovered
            models, and {summary?.workflows.runs24h ?? 0} workflow runs in the last 24h.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="inline-flex rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-0.5">
            {TIME_RANGES.map((r) => (
              <button
                key={r}
                className={`cursor-pointer rounded border-0 px-3 py-[5px] text-[12.5px] font-medium transition-colors ${range === r ? 'bg-[var(--bg-4)] text-[var(--text-0)]' : 'text-[var(--text-2)]'}`}
                onClick={() => setRange(r)}
              >
                {r}
              </button>
            ))}
          </div>
          <button
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors"
            onClick={() => {
              connectRuntimes();
              void refreshSummary();
            }}
          >
            <RefreshCw />
            Refresh
          </button>
        </div>
      </div>

      <div className="mb-[18px] grid grid-cols-4 gap-3.5 max-[1100px]:grid-cols-2 max-[700px]:grid-cols-1">
        <StatCard
          icon={<Users />}
          value={`${summary?.agents.active ?? 0} / ${summary?.agents.total ?? 0}`}
          label="Active agents"
          barColor="var(--accent)"
          iconBg="rgba(124,92,255,0.12)"
          iconColor="var(--accent)"
        />
        <StatCard
          icon={<Workflow />}
          value={String(summary?.workflows.runs24h ?? 0)}
          label="Workflow runs / 24h"
          barColor="var(--green)"
          iconBg="rgba(16,185,129,0.12)"
          iconColor="var(--green)"
        />
        <StatCard
          icon={<Zap />}
          value="$0.00"
          label={`${summary?.skills.enabled ?? 0} enabled skills`}
          barColor="var(--accent-2)"
          iconBg="rgba(0,212,255,0.12)"
          iconColor="var(--accent-2)"
        />
        <StatCard
          icon={<Clock />}
          value={String(summary?.tasks.enabled ?? 0)}
          label={`Scheduled tasks / next ${nextTask}`}
          barColor="var(--pink)"
          iconBg="rgba(236,72,153,0.12)"
          iconColor="var(--pink)"
        />
      </div>

      <div className="mb-[18px] grid grid-cols-2 gap-3.5 max-[700px]:grid-cols-1">
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
              <ChevronsRight /> Quick actions
            </div>
          </div>
          <div className="p-4">
            <div className="grid grid-cols-3 gap-2.5 max-[1100px]:grid-cols-2 max-[700px]:grid-cols-1">
              <QuickBtn icon={<Users />} label="Add New Agent" onClick={() => openDrawer('agent')} />
              <QuickBtn icon={<Workflow />} label="New Workflow" onClick={() => openDrawer('workflow')} />
              <QuickBtn icon={<Wrench />} label="Install Skill" onClick={() => openDrawer('skill')} />
              <QuickBtn icon={<MessageSquare />} label="New Chat" onClick={() => navigate(pathForView('text'))} />
              <QuickBtn icon={<ImageIcon />} label="Generate Image" onClick={() => navigate(pathForView('image'))} />
              <QuickBtn icon={<Video />} label="Render Video" onClick={() => navigate(pathForView('video'))} />
            </div>
          </div>
        </div>

        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
              <Activity /> System health
            </div>
            <span
              className={`inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold ${connected === totalRuntimes && totalRuntimes > 0 ? 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]' : 'border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)]'}`}
            >
              <span className="inline-block h-[7px] w-[7px] rounded-full bg-current" />
              {connected}/{totalRuntimes || 0} runtimes
            </span>
          </div>
          <div className="p-4">
            <div className="flex flex-col gap-3">
              <HealthRow
                label="Runtime coverage"
                value={`${connected}/${totalRuntimes || 0}`}
                pct={totalRuntimes ? (connected / totalRuntimes) * 100 : 0}
                fill="fill-cpu"
              />
              <HealthRow
                label="Discovered models"
                value={String(modelCount)}
                pct={Math.min(100, modelCount * 10)}
                fill="fill-ram"
              />
              <HealthRow
                label="Workflow queue"
                value={`${summary?.workflows.running ?? 0} running`}
                pct={summary?.workflows.running ? 35 : 3}
                fill="fill-vram"
              />
              <HealthRow
                label={executionMode === 'local' ? 'Mode / Local' : 'Mode / Cloud'}
                value={executionMode}
                pct={executionMode === 'local' ? 100 : 50}
                fill="fill-gpu"
                icon={executionMode === 'local' ? <Cpu /> : <Cloud />}
              />
            </div>
          </div>
        </div>
      </div>
      <div className="mb-[18px] grid gap-3.5 xl:grid-cols-[2fr_1fr]">
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
              <Workflow /> Active workflow runs
            </div>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => navigate(pathForView('workflows'))}
            >
              View all
            </button>
          </div>
          <div className="flex flex-col">
            {recentRuns.length > 0 ? (
              recentRuns.map((run) => (
                <div
                  className="flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors last:border-b-0 hover:bg-[var(--bg-2)]"
                  key={run.id}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[rgba(124,92,255,0.15)] text-[var(--accent)] [&>svg]:h-4 [&>svg]:w-4">
                    <PlayCircle />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                      {run.workflowName}
                      <span
                        className={`inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold ${run.status === 'failed' ? 'border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] text-[var(--red)]' : run.status === 'completed' ? 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]' : 'border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)]'}`}
                      >
                        <span
                          className={`inline-block h-[7px] w-[7px] rounded-full bg-current${run.status === 'running' ? ' animate-[orch-pulse_1.6s_ease-in-out_infinite] shadow-[0_0_8px_currentColor]' : ''}`}
                        />
                        {run.status}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                      Triggered by {run.trigger}
                    </div>
                  </div>
                  <div className="shrink-0 text-xs text-[var(--text-2)]">{relativeTime(run.startedAt)}</div>
                </div>
              ))
            ) : (
              <EmptyState title="No workflow runs yet." subtitle="Run a workflow to start collecting history." />
            )}
          </div>
        </div>

        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
              <Activity /> Live activity
            </div>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => navigate(pathForView('activity'))}
            >
              Open
            </button>
          </div>
          <div className="max-h-[360px] overflow-y-auto">
            {activity.map((event) => (
              <div
                className="flex gap-[11px] border-b border-[var(--border-c)] px-4 py-2.5 last:border-b-0"
                key={event.id}
              >
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--bg-3)] text-[var(--text-2)] [&>svg]:h-3 [&>svg]:w-3">
                  {event.tone === 'red' ? <AlertTriangle /> : event.tone === 'green' ? <CheckCircle2 /> : <Zap />}
                </div>
                <div className="flex-1 text-[13px]">
                  <strong>{event.title}</strong> {event.message}
                  <div className="mt-0.5 text-[11.5px] text-[var(--text-3)]">{relativeTime(event.createdAt)}</div>
                </div>
              </div>
            ))}
            {activity.length === 0 && (
              <EmptyState title="No activity yet." subtitle="Activity will appear here as workflows and runs occur." />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({
  icon,
  value,
  label,
  barColor,
  iconBg,
  iconColor,
}: {
  icon: React.ReactNode;
  value: string;
  label: string;
  barColor: string;
  iconBg: string;
  iconColor: string;
}) {
  return (
    <div
      className="relative overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4 transition-[border-color,transform] after:absolute after:left-0 after:right-0 after:top-0 after:h-0.5 after:bg-[var(--bar-color,var(--accent))] after:opacity-70 after:content-[''] hover:-translate-y-px hover:border-[var(--border-strong)]"
      style={{ '--bar-color': barColor, '--icon-bg': iconBg, '--icon-color': iconColor } as React.CSSProperties}
    >
      <div className="flex items-center justify-between">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--icon-bg,rgba(124,92,255,0.12))] text-[var(--icon-color,var(--accent))] [&>svg]:h-4 [&>svg]:w-4">
          {icon}
        </div>
      </div>
      <div className="mt-3 text-[26px] font-bold tracking-[-0.02em] tabular-nums">{value}</div>
      <div className="mt-0.5 text-[12.5px] text-[var(--text-2)]">{label}</div>
    </div>
  );
}

function QuickBtn({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      className="inline-flex h-14 cursor-pointer flex-col items-center justify-center gap-1 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] p-2 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
    >
      <span className="flex">{icon}</span>
      <span className="text-xs font-semibold">{label}</span>
    </button>
  );
}

function HealthRow({
  label,
  value,
  pct,
  fill,
  icon,
}: {
  label: string;
  value: string;
  pct: number;
  fill: 'fill-cpu' | 'fill-gpu' | 'fill-ram' | 'fill-vram';
  icon?: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5">
          {icon}
          {label}
        </span>
        <strong>{value}</strong>
      </div>
      <div className="h-1 flex-1 overflow-hidden rounded-[2px] bg-[var(--bg-4)]">
        <div
          className={`h-full rounded-[2px] transition-[width] duration-[600ms] ${fill}`}
          style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
        />
      </div>
    </div>
  );
}
