import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Reusable form-field primitive: label + control stacked vertically. */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs font-semibold text-[var(--text-1)]">{label}</label>
      {children}
      {hint && <span className="text-[11px] text-[var(--text-3)]">{hint}</span>}
    </div>
  );
}

/** Reusable sub-tab primitive used by panels to switch between views. */
export function SubTab({ active, onClick, children }: { active?: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    <button
      className={cn(
        '-mb-px flex cursor-pointer items-center gap-1.5 whitespace-nowrap border-x-0 border-t-0 border-b-2 px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:text-[var(--text-0)]',
        active ? 'border-[var(--accent)] text-[var(--text-0)]' : 'border-transparent',
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
