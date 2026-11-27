import type { ReactNode } from 'react';
import { Button } from './button';

/**
 * Standard page header: title, subtitle, and optional action buttons.
 * Every routed page renders one of these at the top (see `routes/router.tsx`).
 */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-[22px] flex flex-col gap-3 md:flex-row md:items-start md:justify-between md:gap-4">
      <div className="min-w-0">
        <h1 className="text-[22px] font-bold tracking-[-0.015em]">{title}</h1>
        {subtitle && <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">{subtitle}</p>}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap items-center gap-2 md:shrink-0 md:justify-end">{actions}</div>}
    </div>
  );
}

/** Shared empty state shown when a list/collection has no content. */
export function EmptyState({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-8 text-center text-[var(--text-2)]">
      <div className="mb-1.5 text-sm">{title}</div>
      {subtitle && <div className="text-xs">{subtitle}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

/** Shared loading placeholder. */
export function LoadingState() {
  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-8 text-center text-[var(--text-2)]">
      <div className="mb-1.5 text-sm">Loading...</div>
      <div className="text-xs">Fetching data from server</div>
    </div>
  );
}

/** Shared error state with optional retry action. */
export function ErrorState({ title, message, onRetry }: { title: string; message?: string; onRetry?: () => void }) {
  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-8 text-center text-[var(--red)]">
      <div className="mb-1.5 text-sm">{title}</div>
      {message && <div className="text-xs text-[var(--text-2)]">{message}</div>}
      {onRetry && (
        <Button className="mt-3" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

/** Human-friendly relative time for ISO timestamps. */
export function relativeTime(value: string): string {
  const delta = Date.parse(value) - Date.now();
  const abs = Math.abs(delta);
  const suffix = delta >= 0 ? 'from now' : 'ago';
  const minutes = Math.round(abs / 60000);
  if (minutes < 1) return delta >= 0 ? 'now' : 'just now';
  if (minutes < 60) return `${minutes}m ${suffix}`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ${suffix}`;
  return new Date(value).toLocaleDateString();
}

/** Human-friendly byte formatter. */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = n;
  let unit = -1;
  do {
    value /= 1024;
    unit += 1;
  } while (value >= 1024 && unit < units.length - 1);
  return `${value.toFixed(value >= 100 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}
