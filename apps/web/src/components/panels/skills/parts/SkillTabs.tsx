import { SubTab } from '@/components/ui/field';
import { useSkillsStore } from '@/stores/skillsStore';

/**
 * The tab strip: Installed · Custom · Categories, with live counts.
 *
 * The mock's fourth tab — Marketplace — is deliberately absent. There is no skill registry, no
 * catalogue endpoint and no install source in this build, and the panel that used to render one
 * held a hard-coded array of three skills whose "Install" button created *duplicates* of the
 * seeded rows. Import is the honest version of that idea, and it lives in the header.
 */
export function SkillTabs({ counts }: { counts: Record<'installed' | 'custom' | 'categories' | 'history', number> }) {
  const tab = useSkillsStore((state) => state.tab);
  const setTab = useSkillsStore((state) => state.setTab);

  const tabs = [
    { value: 'installed' as const, label: 'Installed', count: counts.installed },
    { value: 'custom' as const, label: 'Custom', count: counts.custom },
    { value: 'categories' as const, label: 'Categories', count: counts.categories },
    { value: 'history' as const, label: 'History', count: counts.history },
  ];

  return (
    <div className="mb-5 flex gap-0.5 border-b border-[var(--border-c)]">
      {tabs.map((entry) => (
        <SubTab key={entry.value} active={tab === entry.value} onClick={() => setTab(entry.value)}>
          {entry.label}{' '}
          <span className="rounded-lg bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {entry.count}
          </span>
        </SubTab>
      ))}
    </div>
  );
}
