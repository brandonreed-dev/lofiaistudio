import { useEffect } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { DiagnosticStatusChip } from '../shared/SettingsBadges';
import type { DiagnosticRow } from '../../types';

/**
 * The diagnostics dialog.
 *
 * Every line is something that was **measured**: the last runtime probe, the paths the server
 * resolved, the host sample, and the values currently in the form. There is no "100%
 * operational" score — a check that did not run says so, and a check that found a blank
 * endpoint says which one.
 *
 * Escape is handled here rather than by the panel's hotkey hook, because this overlay is the
 * one the user is looking at (the rule that each component owns Escape for what it renders).
 */
export function SettingsDiagnosticsDialog({
  rows,
  busy,
  onRerun,
  onClose,
}: {
  rows: DiagnosticRow[];
  busy: boolean;
  onRerun: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  const passed = rows.filter((row) => row.status === 'pass').length;
  const failed = rows.filter((row) => row.status === 'fail').length;

  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-black/60 p-5">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-diagnostics-title"
        className="flex max-h-[88vh] w-[min(680px,94vw)] flex-col overflow-hidden rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[0_30px_80px_rgba(0,0,0,0.45)]"
      >
        <div className="flex items-center gap-3 border-b border-[var(--border-c)] px-5 py-4">
          <h2 id="settings-diagnostics-title" className="flex-1 text-base font-bold">
            Diagnostics
          </h2>
          <button
            type="button"
            aria-label="Close diagnostics"
            className="cursor-pointer rounded-md border-0 bg-transparent p-1.5 text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)]"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <ul className="flex flex-col gap-2.5">
            {rows.map((row) => (
              <li
                key={row.id}
                data-diagnostic={row.id}
                className="flex items-start justify-between gap-3 rounded-[10px] bg-[var(--bg-2)] px-3.5 py-3"
              >
                <div className="min-w-0">
                  <div className="text-[13.5px] font-semibold">{row.label}</div>
                  <div className="mt-0.5 break-words text-xs text-[var(--text-3)]">{row.detail}</div>
                </div>
                <DiagnosticStatusChip status={row.status} />
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-center gap-3 border-t border-[var(--border-c)] px-5 py-3.5">
          <p className="flex-1 text-xs text-[var(--text-3)]">
            {passed} of {rows.length} checks passed
            {failed > 0 ? ` · ${failed} runtime${failed === 1 ? '' : 's'} did not answer` : ''}. Runtime rows are the
            server’s last probe; the endpoint and directory rows read the values in this form.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={onRerun}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw size={14} className={busy ? 'animate-spin' : undefined} />
            {busy ? 'Checking…' : 'Re-run'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 cursor-pointer items-center whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
