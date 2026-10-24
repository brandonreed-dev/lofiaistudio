import { CheckCircle2 } from 'lucide-react';
import type { SkillAttentionRow } from '../types';

const TONE: Record<SkillAttentionRow['tone'], string> = {
  ok: 'var(--green)',
  warn: 'var(--amber)',
  err: 'var(--red)',
  muted: 'var(--text-2)',
  accent: 'var(--accent)',
};

/**
 * What needs attention, derived from real signals.
 *
 * Every row comes from a fact about the rows on screen — a declared runtime that is not answering,
 * a rate that has dropped, a switch that is off, work nothing has called — and every row's action
 * is real: the unavailable one opens Servers (where a runtime can actually be started) and the
 * others open the skill. A row with nothing to do is not produced.
 */
export function SkillAttentionCard({
  rows,
  onAction,
}: {
  rows: SkillAttentionRow[];
  onAction: (row: SkillAttentionRow) => void;
}) {
  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4">
      <div className="mb-3 flex items-center gap-2">
        <b className="text-[13.5px]">Needs attention</b>
      </div>
      {rows.length === 0 ? (
        <div className="flex items-center gap-2 py-6 text-[13px] text-[var(--text-2)]">
          <CheckCircle2 size={14} className="text-[var(--green)]" />
          Nothing needs attention — every skill has what it needs.
        </div>
      ) : (
        <div className="flex flex-col">
          {rows.slice(0, 4).map((row) => (
            <div
              key={row.id}
              className="flex items-start gap-3 border-t border-[var(--border-c)] py-2.5 first:border-t-0"
            >
              <span
                className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                style={{ background: TONE[row.tone] }}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-[var(--text-0)]">{row.title}</div>
                <div className="mt-0.5 line-clamp-2 text-[12px] text-[var(--text-2)]">{row.detail}</div>
              </div>
              {row.action && (
                <button
                  type="button"
                  onClick={() => onAction(row)}
                  className="shrink-0 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 py-1 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)]"
                >
                  {row.action.label}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
