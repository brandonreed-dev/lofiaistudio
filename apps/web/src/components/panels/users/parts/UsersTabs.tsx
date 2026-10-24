import { SubTab } from '@/components/ui/field';
import { USERS_TABS, type UsersTab } from '../usersPanelHelpers';

/** The tab labels, in the order the strip shows them. */
const TAB_LABELS: Record<UsersTab, string> = {
  members: 'Members',
  roles: 'Roles & permissions',
  organizations: 'Organizations',
  security: 'Security',
  audit: 'Audit log',
};

/**
 * The tab strip.
 *
 * The tabs are URL state (`?tab=`), so `/roles` can deep-link to the Roles tab —
 * the strip only writes the value the panel reads. `SubTab` is the repo's tab
 * control and carries no `role="tab"`, so the container is a plain group rather than
 * a `tablist` (a tablist whose children are not tabs is an axe violation).
 */
export function UsersTabs({
  tab,
  onSelect,
  counts,
}: {
  tab: UsersTab;
  onSelect: (tab: UsersTab) => void;
  counts: Partial<Record<UsersTab, number>>;
}) {
  return (
    <div className="mb-4 flex gap-0.5 border-b border-[var(--border-c)]" role="group" aria-label="Users console">
      {USERS_TABS.map((value) => {
        const count = counts[value];
        return (
          <SubTab key={value} active={tab === value} onClick={() => onSelect(value)}>
            {TAB_LABELS[value]}
            {count !== undefined && (
              <span className="rounded-lg bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
                {count}
              </span>
            )}
          </SubTab>
        );
      })}
    </div>
  );
}
