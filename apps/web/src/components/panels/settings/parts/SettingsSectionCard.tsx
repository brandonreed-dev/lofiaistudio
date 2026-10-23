import type { ReactNode } from 'react';
import { SettingsChip, type SettingsChipTone } from './shared/SettingsBadges';

/**
 * One section of the settings column: a title, a real badge, and its rows.
 *
 * `aria-labelledby` points at the heading so the region is announced by name, which is what
 * makes a five-section page navigable by screen reader rather than a run of unlabelled
 * groups.
 */
export function SettingsSectionCard({
  id,
  title,
  badge,
  badgeTone = 'accent',
  children,
}: {
  /** The category id, for the heading's own id. */
  id: string;
  title: string;
  /** A real figure or fact, or `undefined` when the section has none to show. */
  badge?: string | undefined;
  badgeTone?: SettingsChipTone;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={`settings-section-${id}`}
      className="rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] p-5 transition-colors"
    >
      <div className="mb-1 flex items-center justify-between gap-3 border-b border-[var(--border-c)] pb-3">
        <h2 id={`settings-section-${id}`} className="text-[17px] font-bold tracking-[-0.01em]">
          {title}
        </h2>
        {badge && <SettingsChip tone={badgeTone}>{badge}</SettingsChip>}
      </div>
      {children}
    </section>
  );
}
