import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { AccessCheck, UsersKpis } from '../types';

/**
 * The five figures and the access-health card.
 *
 * Every figure is counted from the rows the panel holds. Sessions is `—` until the
 * read answers, and the health card shows **only** the checks the app can evaluate
 * — see `usersHelpers.accessChecks` for why 2FA coverage and an invitation-expiry
 * policy are absent rather than permanently red.
 */
export function UsersKpiRow({ kpis, checks }: { kpis: UsersKpis; checks: AccessCheck[] }) {
  const cards: Array<{ label: string; value: string; tone: string }> = [
    { label: 'Total users', value: String(kpis.total), tone: 'var(--accent)' },
    { label: 'Active', value: String(kpis.active), tone: 'var(--green)' },
    { label: 'Invited', value: String(kpis.invited), tone: 'var(--accent-2)' },
    { label: 'Disabled', value: String(kpis.disabled), tone: 'var(--red)' },
    // A figure with no measurement is not zero.
    { label: 'Active sessions', value: kpis.sessions === null ? '—' : String(kpis.sessions), tone: 'var(--blue)' },
  ];

  return (
    <div className="mb-4 grid gap-3 lg:grid-cols-[repeat(5,minmax(0,1fr))_1.7fr]">
      {cards.map((card) => (
        <div
          key={card.label}
          className="min-w-0 rounded-[14px] border border-[var(--border-c)] border-t-[3px] bg-[var(--bg-1)] px-3.5 py-3"
          style={{ borderTopColor: card.tone }}
        >
          <div className="text-xs text-[var(--text-2)]">{card.label}</div>
          <div className="text-2xl font-bold tracking-[-0.02em] tabular-nums">{card.value}</div>
        </div>
      ))}
      <AccessHealthCard checks={checks} />
    </div>
  );
}

/**
 * The health card.
 *
 * It lists the *failing* checks with their fixes, and collapses to a one-line
 * reassurance when everything passes — a card that always showed four ticks would
 * be decoration.
 */
export function AccessHealthCard({
  checks,
  onAction,
}: {
  checks: AccessCheck[];
  onAction?: (check: AccessCheck) => void;
}) {
  const passing = checks.filter((check) => check.ok).length;
  const failing = checks.filter((check) => !check.ok);
  const allPass = failing.length === 0;

  return (
    <div className="rounded-[14px] border border-[var(--border-c)] bg-[var(--bg-1)] px-4 py-3">
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <b className="text-sm">Access health</b>
        <span
          className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
            allPass
              ? 'bg-[rgba(16,185,129,0.12)] text-[var(--green)]'
              : 'bg-[rgba(245,158,11,0.12)] text-[var(--amber)]'
          }`}
        >
          {passing} of {checks.length} checks pass
        </span>
      </div>
      {allPass ? (
        <div className="flex items-center gap-2 py-1 text-[12.5px] text-[var(--text-2)]">
          <CheckCircle2 size={14} className="text-[var(--green)]" />
          Everything looks good.
        </div>
      ) : (
        failing.slice(0, 3).map((check) => (
          <div key={check.id} className="flex flex-wrap items-center gap-2 py-1 text-[12.5px]">
            <AlertTriangle size={14} className="shrink-0 text-[var(--amber)]" />
            <span className="min-w-0 flex-1">
              <b className="font-semibold">{check.title}.</b>{' '}
              <span className="text-[var(--text-2)]">{check.detail}</span>
            </span>
            {check.action && onAction && (
              <button
                type="button"
                className="shrink-0 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-1 text-[11.5px] font-semibold transition-colors hover:bg-[var(--bg-2)]"
                onClick={() => onAction(check)}
              >
                {check.action.label}
              </button>
            )}
          </div>
        ))
      )}
    </div>
  );
}
