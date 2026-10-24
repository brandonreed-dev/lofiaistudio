import { useState } from 'react';
import type { Agent } from '@lofiaistudio/shared';
import type { SkillEntry } from '../../types';
import { SkillGrantDialog } from './SkillGrantDialog';

/**
 * The bulk toolbar.
 *
 * Kept from the panel this replaced — the mock has no bulk actions at all, and dropping the
 * capability a redesign does not draw is a regression. The selection lives in the store so the
 * table's checkboxes and this bar cannot disagree, and it is cleared whenever the tab changes.
 */
export function SkillBulkBar({
  selected,
  agents,
  onExport,
  onGrant,
  onDelete,
  onClear,
}: {
  selected: SkillEntry[];
  agents: Agent[];
  onExport: (entries: SkillEntry[]) => void;
  onGrant: (entries: SkillEntry[], targets: Agent[]) => void;
  onDelete: (entries: SkillEntry[]) => void;
  onClear: () => void;
}) {
  const [granting, setGranting] = useState(false);

  if (selected.length === 0) return null;

  return (
    <>
      <div className="fixed bottom-6 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] px-4 py-2.5 shadow-[0_10px_30px_rgba(0,0,0,0.35)]">
        <b className="text-[13px]">{selected.length} selected</b>
        <button
          type="button"
          onClick={() => onExport(selected)}
          className="h-7 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold"
        >
          Export
        </button>
        <button
          type="button"
          onClick={() => setGranting(true)}
          className="h-7 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold"
        >
          Grant to agent
        </button>
        <button
          type="button"
          onClick={() => onDelete(selected)}
          className="h-7 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold text-[var(--red)]"
        >
          Delete
        </button>
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear selection"
          className="h-7 cursor-pointer rounded-md border-0 bg-transparent px-2 text-xs font-semibold text-[var(--text-2)] hover:bg-[var(--bg-3)]"
        >
          ✕
        </button>
      </div>

      {granting && (
        <SkillGrantDialog
          skillName={selected.length === 1 ? selected[0]!.skill.name : `${selected.length} skills`}
          {...(selected.length === 1 ? { skillId: selected[0]!.skill.id } : {})}
          agents={agents}
          onCancel={() => setGranting(false)}
          onGrant={(targets) => {
            setGranting(false);
            onGrant(selected, targets);
          }}
        />
      )}
    </>
  );
}
