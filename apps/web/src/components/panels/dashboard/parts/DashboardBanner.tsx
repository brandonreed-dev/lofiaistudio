import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { DashboardSummary } from '@lofiaistudio/shared';
import { useAppStore } from '@/stores/appStore';
import { pathForView } from '@/routes/routePaths';

/**
 * The local-first banner.
 *
 * Its claim is derived from `executionMode` and the real runtime counts — never
 * a static "3/7 online" literal — and the action opens the Runtime hub.
 */
export function DashboardBanner({ summary }: { summary?: DashboardSummary | undefined }) {
  const navigate = useNavigate();
  const executionMode = useAppStore((state) => state.executionMode);
  const connected = summary?.runtimes.connected ?? 0;
  const total = summary?.runtimes.total ?? 0;
  const local = executionMode === 'local';
  const counts = summary ? `${connected}/${total} runtimes online.` : 'Checking runtimes…';

  return (
    <div className="mb-[18px] flex items-center gap-3 rounded-[10px] border border-[rgba(124,92,255,0.25)] bg-gradient-to-r from-[rgba(124,92,255,0.08)] to-[rgba(0,212,255,0.04)] px-3.5 py-2.5 text-[13px]">
      <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[rgba(124,92,255,0.15)] text-[var(--accent)] [&>svg]:h-3.5 [&>svg]:w-3.5">
        {local ? <CheckCircle2 /> : <ShieldAlert />}
      </div>
      <div className="min-w-0 flex-1">
        <strong>{local ? 'Local-first mode active.' : 'Cloud burst mode active.'}</strong>{' '}
        {local ? `${counts} No automatic cloud fallback.` : 'Routing inference through the configured cloud providers.'}
      </div>
      <button
        type="button"
        className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
        onClick={() => navigate(pathForView('servers'))}
      >
        Runtime hub →
      </button>
    </div>
  );
}
