import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/ui/feedback';
import { SubTab } from '@/components/ui/field';
import { ProjectScopeSelect } from '../../shared/ProjectScopeSelect';
import { useJobsStore } from '@/stores/jobsStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { JOB_TABS } from '../jobCatalog';
import type { JobsTab } from '../types';

/**
 * The panel's header and its four-tab strip.
 *
 * The badge on each tab is a **real per-tab count** (`jobTabCounts`): three of the jobs by
 * trigger, and the run count on History. The panel it replaces showed the whole collection
 * length on the Scheduled tab while the list filtered to enabled jobs, so the badge and the
 * rows disagreed by however many paused jobs existed.
 *
 * The tab is store state rather than a prop because the header sets it and the body renders
 * it, and it is persisted — reopening the panel returns to the view you left.
 */
export function JobsHeader({ counts }: { counts: Record<JobsTab, number> }) {
  const tab = useJobsStore((state) => state.tab);
  const setTab = useJobsStore((state) => state.setTab);
  const openDrawer = useOrchestrationStore((state) => state.openDrawer);

  return (
    <>
      <PageHeader
        title="Jobs"
        subtitle="When agents wake up and what they do. Cron, event triggers, and on-demand runs."
        actions={
          <>
            <ProjectScopeSelect id="jobs-scope" />
            <button
              type="button"
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
              onClick={() => openDrawer('job')}
            >
              <Plus size={14} />
              New job
            </button>
          </>
        }
      />

      <div className="mb-5 flex gap-0.5 border-b border-[var(--border-c)]">
        {JOB_TABS.map((entry) => (
          <SubTab key={entry.id} active={tab === entry.id} onClick={() => setTab(entry.id)}>
            {entry.label}
            <span className="rounded-lg bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
              {counts[entry.id]}
            </span>
          </SubTab>
        ))}
      </div>
    </>
  );
}
