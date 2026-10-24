import type { SkillEntry } from '../types';
import { categoryColour } from '../skillCatalog';
import { formatCount } from '@/lib/formatMetrics';

/**
 * The most-used skills in the window, as a bar list.
 *
 * Ordered and sized by **recorded runs**, so a skill nobody has called cannot appear — which is
 * why the card renders an empty state rather than a list of zeros. The mock's version was driven
 * by a stored counter that only the workflow runner maintained.
 */
export function SkillMostUsedCard({ entries }: { entries: SkillEntry[] }) {
  const max = entries[0]?.stats.runs ?? 1;

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4">
      <div className="mb-3 flex items-center gap-2">
        <b className="text-[13.5px]">Most used · 7 days</b>
      </div>
      {entries.length === 0 ? (
        <div className="py-6 text-[13px] text-[var(--text-2)]">No skill has run in this window yet.</div>
      ) : (
        <div className="flex flex-col gap-2">
          {entries.map((entry) => (
            <div key={entry.skill.id} className="flex items-center gap-2.5">
              <span
                className="w-[190px] shrink-0 truncate font-mono text-[12px] text-[var(--text-1)]"
                title={entry.skill.name}
              >
                {entry.skill.name}
              </span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--bg-3)]">
                <span
                  className="block h-full rounded-full"
                  style={{
                    width: `${Math.max(4, (entry.stats.runs / max) * 100)}%`,
                    background: categoryColour(entry.skill.category),
                  }}
                />
              </span>
              <span className="w-11 shrink-0 text-right text-[12px] tabular-nums text-[var(--text-2)]">
                {formatCount(entry.stats.runs)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
