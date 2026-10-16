import type { ReactNode } from 'react';

/**
 * The card the sign-in page and the account menu's dialogs share: brand mark,
 * title, subtitle, then whatever form the caller renders.
 */
export function AuthCard({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors w-full max-w-[400px] p-0">
      <div className="flex items-start justify-between gap-2.5 border-b border-[var(--border)] px-6 py-5">
        <div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[var(--accent)] to-[var(--accent-2)] text-white shadow-[0_0_18px_-4px_var(--accent-glow)]">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-5 w-5">
            <path d="M12 2 2 7l10 5 10-5-10-5ZM2 17l10 5 10-5M2 12l10 5 10-5" />
          </svg>
        </div>
        <div className="mt-3 min-w-0">
          <div className="text-lg font-semibold">LoFi AI Studio</div>
          <div className="mt-1 text-[13px] font-semibold text-[var(--text-0)]">{title}</div>
          <div className="mt-0.5 text-xs text-[var(--text-2)]">{subtitle}</div>
        </div>
      </div>
      {children}
    </div>
  );
}
