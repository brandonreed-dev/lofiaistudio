import { PageHeader } from '@/components/ui/feedback';
import { useActiveView } from '@/routes/router';
import { VIEW_LABELS } from '@/stores';

export function ComingSoonPanel({ title }: { title?: string }) {
  const activeView = useActiveView();
  const label =
    title ?? (activeView && activeView !== 'dashboard' ? VIEW_LABELS[activeView] : undefined) ?? 'Coming Soon';

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <PageHeader title={label} subtitle="This section is under construction. Check back soon!" />
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
        <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">Coming Soon</div>
        </div>
      </div>
    </div>
  );
}
