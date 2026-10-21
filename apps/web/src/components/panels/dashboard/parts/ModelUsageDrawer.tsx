import { X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { DashboardMetrics, ProviderId } from '@lofiaistudio/shared';
import { RUNTIME_LABELS } from '@lofiaistudio/shared';
import { relativeTime } from '@/components/ui/feedback';
import { formatDuration } from '@/lib/format';
import { useDashboardStore } from '@/stores/dashboardStore';
import { useModelStore } from '@/stores/modelStore';
import { pathForView } from '@/routes/routePaths';
import { modelErrorRate, modelKey } from '../dashboardHelpers';
import { StatusPill } from './shared/StatusPill';

/**
 * The model details drawer.
 *
 * Shows exactly what the leaderboard measured for the selected model in the
 * current window. "Chat with this model" sets provider **and** model together
 * (the same `selectModelForProvider` the Models panel uses), so the two cannot
 * disagree.
 */
export function ModelUsageDrawer({ metrics }: { metrics?: DashboardMetrics | undefined }) {
  const navigate = useNavigate();
  const selectedKey = useDashboardStore((state) => state.selectedModelKey);
  const selectModel = useDashboardStore((state) => state.selectModel);
  const selectModelForProvider = useModelStore((state) => state.selectModelForProvider);

  if (!selectedKey || !metrics) return null;
  const row = metrics.models.find((entry) => modelKey(entry) === selectedKey);
  if (!row) return null;

  const errorRate = modelErrorRate(row);
  const runtime = row.runtime
    ? (RUNTIME_LABELS[row.runtime as keyof typeof RUNTIME_LABELS] ?? row.runtime)
    : 'Unknown runtime';

  return (
    <aside
      aria-label="Model usage details"
      className="fixed inset-y-0 right-0 z-30 flex w-[380px] max-w-full flex-col overflow-y-auto border-l border-[var(--border-c)] bg-[var(--bg-1)] shadow-[-10px_0_30px_rgba(0,0,0,0.25)]"
    >
      <div className="flex items-center gap-2 border-b border-[var(--border-c)] px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold" title={row.modelId}>
            {row.modelId}
          </h2>
          <div className="text-xs text-[var(--text-2)]">
            {runtime} · {row.modality}
          </div>
        </div>
        <button
          type="button"
          onClick={() => selectModel(null)}
          aria-label="Close model details"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)]"
        >
          <X size={15} />
        </button>
      </div>

      <div className="flex-1 px-4 py-4">
        <div className="mb-3 flex items-center gap-2">
          <StatusPill tone={errorRate > 2 ? 'err' : errorRate > 1 ? 'warn' : 'ok'}>
            {errorRate.toFixed(1)}% error rate
          </StatusPill>
          <span className="text-xs text-[var(--text-3)]">this period</span>
        </div>

        <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-[13px]">
          <dt className="text-[var(--text-2)]">Requests</dt>
          <dd className="text-right font-semibold tabular-nums">{row.requests.toLocaleString()}</dd>
          <dt className="text-[var(--text-2)]">Errors</dt>
          <dd className="text-right tabular-nums">{row.errors.toLocaleString()}</dd>
          <dt className="text-[var(--text-2)]">Avg latency</dt>
          <dd className="text-right tabular-nums">
            {row.avgLatencyMs !== null ? formatDuration(row.avgLatencyMs) : 'Not reported'}
          </dd>
          <dt className="text-[var(--text-2)]">Tokens</dt>
          <dd className="text-right tabular-nums">{row.tokens > 0 ? row.tokens.toLocaleString() : 'Not reported'}</dd>
          <dt className="text-[var(--text-2)]">Throughput</dt>
          <dd className="text-right tabular-nums">
            {row.tokensPerSecond !== null ? `${row.tokensPerSecond.toFixed(1)} tok/s` : '—'}
          </dd>
          <dt className="text-[var(--text-2)]">Last used</dt>
          <dd className="text-right">{row.lastUsedAt ? relativeTime(row.lastUsedAt) : '—'}</dd>
        </dl>

        <p className="mt-4 text-[11.5px] leading-snug text-[var(--text-3)]">
          Figures cover the selected range only. Token counts are shown when the runtime reported them; an unreported
          count is never rendered as zero.
        </p>
      </div>

      <div className="flex flex-col gap-2 border-t border-[var(--border-c)] p-4">
        <button
          type="button"
          onClick={() => navigate(pathForView('models'))}
          className="inline-flex h-8 cursor-pointer items-center justify-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)]"
        >
          Open in Models
        </button>
        {row.modality === 'text' && (
          <button
            type="button"
            onClick={() => {
              selectModelForProvider('text', (row.runtime ?? null) as ProviderId | null, row.modelId);
              navigate(pathForView('text'));
            }}
            className="inline-flex h-8 cursor-pointer items-center justify-center rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff]"
          >
            Chat with this model
          </button>
        )}
      </div>
    </aside>
  );
}
