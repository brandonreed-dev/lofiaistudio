import { useState } from 'react';
import { Lightbulb, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { DashboardMetrics, DashboardSummary } from '@lofiaistudio/shared';
import { useWorkflowRuns, useCollection } from '@/lib/queries/collections';
import { useRuntimes } from '@/lib/queries/runtimes';
import { useModelStore } from '@/stores/modelStore';
import { useChatStore } from '@/stores/chatStore';
import { completeText } from '@/lib/services/textService';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { pathForView } from '@/routes/routePaths';
import { buildInsights } from '../dashboardHelpers';
import { DashboardCard } from './shared/DashboardCard';

/**
 * Deterministic signals, with an *optional* on-device explanation.
 *
 * The four rows are computed from real state (offline runtimes, failing
 * workflows, overdue cards, failed requests). The badge says "from your data";
 * only when the user asks the local model to explain them does it become
 * "on-device", because only then did a model actually run.
 */
export function InsightsCard({
  summary,
  metrics,
  className,
}: {
  summary?: DashboardSummary | undefined;
  metrics?: DashboardMetrics | undefined;
  className?: string;
}) {
  const navigate = useNavigate();
  const { data: runs = [] } = useWorkflowRuns();
  const { data: runtimes = [] } = useRuntimes();
  const { data: tasks = [] } = useCollection('tasks');
  const selectedModel = useModelStore((state) => state.selectedModel.text);
  const selectedProvider = useModelStore((state) => state.selectedProvider.text);
  const parameters = useChatStore((state) => state.parameters);
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const [explaining, setExplaining] = useState(false);
  const [reply, setReply] = useState<string | null>(null);

  const insights = summary && metrics ? buildInsights({ summary, metrics, runs, runtimes, tasks }) : [];

  const explain = async () => {
    if (!selectedModel || insights.length === 0) return;
    setExplaining(true);
    try {
      const lines = insights.map((insight) => `- ${insight.title}: ${insight.detail}`).join('\n');
      const text = await completeText({
        modelId: selectedModel,
        provider: selectedProvider,
        params: parameters,
        prompt: [
          'You are a local AI studio assistant. Explain briefly and concretely what the following dashboard signals mean and what to check first. Two or three short sentences.',
          '',
          lines,
        ].join('\n'),
      });
      setReply(text.trim());
    } catch {
      pushToast('The local model could not produce an explanation');
    } finally {
      setExplaining(false);
    }
  };

  return (
    <DashboardCard
      title="✦ Analyst insights"
      icon={<Lightbulb />}
      className={className}
      action={
        <span className="rounded-full border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-2)]">
          {reply ? 'on-device' : 'from your data'}
        </span>
      }
    >
      {insights.length === 0 ? (
        <div className="py-6 text-center text-xs text-[var(--text-2)]">Nothing needs attention right now.</div>
      ) : (
        <div className="flex flex-col">
          {insights.map((insight) => (
            <div
              key={insight.id}
              className="flex gap-2.5 border-t border-[var(--border-c)] py-2.5 first:border-t-0 first:pt-0"
            >
              <span
                className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                style={{
                  background:
                    insight.tone === 'red'
                      ? 'var(--red)'
                      : insight.tone === 'amber'
                        ? 'var(--amber)'
                        : insight.tone === 'green'
                          ? 'var(--green)'
                          : 'var(--accent)',
                }}
              />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold">{insight.title}</div>
                <div className="mt-0.5 text-[11.5px] leading-snug text-[var(--text-2)]">{insight.detail}</div>
                <button
                  type="button"
                  onClick={() => navigate(pathForView(insight.view))}
                  className="mt-1 cursor-pointer border-0 bg-transparent p-0 text-[11.5px] font-semibold text-[var(--accent)]"
                >
                  {insight.actionLabel} →
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {insights.length > 0 && (
        <div className="mt-2 border-t border-[var(--border-c)] pt-2">
          <button
            type="button"
            disabled={!selectedModel || explaining}
            title={
              selectedModel ? 'Ask the selected local model to explain these signals' : 'Select a text model first'
            }
            onClick={() => void explain()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-1 text-[11.5px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Sparkles size={12} />
            {explaining ? 'Thinking…' : 'Explain on-device'}
          </button>
          {reply && (
            <p className="mt-2 whitespace-pre-wrap rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-2 text-[12px] leading-snug text-[var(--text-1)]">
              {reply}
            </p>
          )}
        </div>
      )}
    </DashboardCard>
  );
}
