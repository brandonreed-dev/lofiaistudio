import { PageHeader } from '@/components/ui/feedback';
import { useActiveView } from '@/routes/router';
import { VIEW_LABELS } from '@/stores';

export function ComingSoonPanel({ title }: { title?: string }) {
  const activeView = useActiveView();
  const label = title ?? (activeView && activeView !== 'dashboard' ? VIEW_LABELS[activeView] : undefined) ?? 'Coming Soon';

  return (
    <div className="orch-view">
      <PageHeader title={label} subtitle="This section is under construction. Check back soon!" />
      <div className="orch-card">
        <div className="orch-card-header">
          <div className="orch-card-title">Coming Soon</div>
        </div>
      </div>
    </div>
  );
}