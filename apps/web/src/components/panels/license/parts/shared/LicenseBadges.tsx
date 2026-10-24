import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The panel's chips.
 *
 * Kept together so a KPI caption, an edition tag and a licence identifier cannot drift in tone
 * — the `IntegrationBadges` / `SettingsBadges` rule. Tones come from the fact being shown,
 * never from a second judgement made at the call site.
 */

const CHIP_TONE = {
  muted: 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-2)]',
  accent: 'border-[rgba(124,92,255,0.25)] bg-[rgba(124,92,255,0.12)] text-[var(--accent)]',
  ok: 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]',
  warn: 'border-[rgba(245,158,11,0.25)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)]',
} as const;

export type LicenseChipTone = keyof typeof CHIP_TONE;

/** A small chip: a card badge, a licence identifier, a state. */
export function LicenseChip({ children, tone = 'muted' }: { children: ReactNode; tone?: LicenseChipTone }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold',
        CHIP_TONE[tone],
      )}
    >
      {children}
    </span>
  );
}
