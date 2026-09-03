import type { ReactNode } from 'react';

/**
 * Standard page header: title, subtitle, and optional action buttons.
 * Every routed page renders one of these at the top (see `routes/router.tsx`).
 */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="orch-view-header">
      <div>
        <h1 className="orch-view-title">{title}</h1>
        {subtitle && <p className="orch-view-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="orch-view-actions">{actions}</div>}
    </div>
  );
}

/** Shared empty state shown when a list/collection has no content. */
export function EmptyState({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="orch-card" style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>
      <div style={{ fontSize: 14, marginBottom: 6 }}>{title}</div>
      {subtitle && <div style={{ fontSize: 12 }}>{subtitle}</div>}
      {action && <div style={{ marginTop: 12 }}>{action}</div>}
    </div>
  );
}

/** Shared loading placeholder. */
export function LoadingState() {
  return (
    <div className="orch-card" style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>
      <div style={{ fontSize: 14, marginBottom: 6 }}>Loading...</div>
      <div style={{ fontSize: 12 }}>Fetching data from server</div>
    </div>
  );
}

/** Shared error state with optional retry action. */
export function ErrorState({ title, message, onRetry }: { title: string; message?: string; onRetry?: () => void }) {
  return (
    <div className="orch-card" style={{ padding: 32, textAlign: 'center', color: 'var(--red)' }}>
      <div style={{ fontSize: 14, marginBottom: 6 }}>{title}</div>
      {message && <div style={{ fontSize: 12, color: 'var(--text-2)' }}>{message}</div>}
      {onRetry && (
        <button className="orch-btn primary" style={{ marginTop: 12 }} onClick={onRetry}>
          Retry
        </button>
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
