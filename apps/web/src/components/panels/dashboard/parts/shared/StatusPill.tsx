import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type PillTone = 'ok' | 'warn' | 'err' | 'muted' | 'accent';

const TONES: Record<PillTone, string> = {
  ok: 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]',
  warn: 'border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)]',
  err: 'border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] text-[var(--red)]',
  muted: 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-2)]',
  accent: 'border-[rgba(124,92,255,0.25)] bg-[rgba(124,92,255,0.12)] text-[var(--accent)]',
};

/** The small status pill used by health, runs and reliability rows. */
export function StatusPill({ tone, children }: { tone: PillTone; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold',
        TONES[tone],
      )}
    >
      <span className="inline-block h-[7px] w-[7px] rounded-full bg-current" />
      {children}
    </span>
  );
}
