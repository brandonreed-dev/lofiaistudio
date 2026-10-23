import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { DiagnosticStatus } from '../../types';

/**
 * The two chips the panel renders.
 *
 * Kept together so a section badge, a KPI caption and a diagnostic row cannot drift in
 * tone — the `IntegrationBadges` rule. Tones come from the row's own derived state, never
 * from a second judgement made at the call site.
 */

const CHIP_TONE = {
  muted: 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-2)]',
  accent: 'border-[rgba(124,92,255,0.25)] bg-[rgba(124,92,255,0.12)] text-[var(--accent)]',
  ok: 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]',
  warn: 'border-[rgba(245,158,11,0.25)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)]',
  er: 'border-[rgba(239,68,68,0.25)] bg-[rgba(239,68,68,0.12)] text-[var(--red)]',
} as const;

export type SettingsChipTone = keyof typeof CHIP_TONE;

/** A small chip: a section badge, a coverage caption, a status. */
export function SettingsChip({ children, tone = 'muted' }: { children: ReactNode; tone?: SettingsChipTone }) {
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

const DIAGNOSTIC_TONE: Record<DiagnosticStatus, SettingsChipTone> = {
  pass: 'ok',
  warn: 'warn',
  fail: 'er',
};

const DIAGNOSTIC_LABEL: Record<DiagnosticStatus, string> = {
  pass: 'Pass',
  warn: 'Check',
  fail: 'Fail',
};

/** One diagnostic row's outcome, in words as well as colour. */
export function DiagnosticStatusChip({ status }: { status: DiagnosticStatus }) {
  return <SettingsChip tone={DIAGNOSTIC_TONE[status]}>{DIAGNOSTIC_LABEL[status]}</SettingsChip>;
}
