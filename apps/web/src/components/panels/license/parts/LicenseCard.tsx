import type { ReactNode } from 'react';
import { LicenseChip, type LicenseChipTone } from './shared/LicenseBadges';

/**
 * One card of the panel: a heading, an optional real badge, and its content.
 *
 * `aria-labelledby` points at the heading so the region is announced by name — a page of four
 * cards with no names is a run of unlabelled groups to a screen reader.
 */
export function LicenseCard({
  id,
  title,
  badge,
  badgeTone = 'muted',
  children,
}: {
  /** The card's own id, for its heading. */
  id: string;
  title: string;
  /** A real fact to show in the header, or `undefined` when the card has none. */
  badge?: string | undefined;
  badgeTone?: LicenseChipTone;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={`license-card-${id}`}
      className="min-w-0 rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] p-5 transition-colors"
    >
      <div className="mb-2 flex items-center justify-between gap-3 border-b border-[var(--border-c)] pb-3">
        <h2 id={`license-card-${id}`} className="text-[17px] font-bold tracking-[-0.01em]">
          {title}
        </h2>
        {badge && <LicenseChip tone={badgeTone}>{badge}</LicenseChip>}
      </div>
      {children}
    </section>
  );
}
