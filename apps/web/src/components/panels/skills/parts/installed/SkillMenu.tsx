import { useEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import type { SkillEntry } from '../../types';
import type { SkillActions } from '../../hooks/useSkillActions';
import { skillDeleteImpact } from '../../skillHelpers';

/**
 * A row's `⋯` menu.
 *
 * The open flag lives here rather than in the row or the store: one component uses it, and a menu
 * that closed only on a second click of its own button would be a trap — so it also closes on
 * Escape and on a click outside.
 *
 * Every entry is real. "Edit definition" and "Version history" open the same lightbox on different
 * tabs, Enable/Disable writes the stored flag, and Delete goes through the shared confirm with the
 * actual consequences spelled out.
 */
export function SkillMenu({ entry, actions }: { entry: SkillEntry; actions: SkillActions }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { skill } = entry;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const run = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-label={`More actions for ${skill.name}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
      >
        <MoreHorizontal size={14} />
      </button>
      {open && (
        <div className="absolute right-0 top-8 z-10 min-w-[180px] rounded-lg border border-[var(--border-c)] bg-[var(--bg-1)] p-1 shadow-[0_10px_30px_rgba(0,0,0,0.25)]">
          <MenuItem onClick={() => run(() => actions.open(skill, 'definition'))}>Edit definition</MenuItem>
          <MenuItem onClick={() => run(() => actions.open(skill, 'test'))}>Test run…</MenuItem>
          <MenuItem onClick={() => run(() => actions.open(skill, 'versions'))}>Version history</MenuItem>
          <MenuItem onClick={() => run(() => void actions.duplicate(skill))}>Duplicate</MenuItem>
          <MenuItem onClick={() => run(() => void actions.setEnabled(skill, !skill.enabled))}>
            {skill.enabled ? 'Disable' : 'Enable'}
          </MenuItem>
          <MenuItem onClick={() => run(() => actions.exportSkill(skill))}>Export JSON</MenuItem>
          <MenuItem danger onClick={() => run(() => void actions.remove(skill, skillDeleteImpact(entry)))}>
            Delete…
          </MenuItem>
        </div>
      )}
    </div>
  );
}

function MenuItem({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`block w-full cursor-pointer rounded-md border-0 bg-transparent px-3 py-1.5 text-left text-[13px] transition-colors hover:bg-[var(--bg-3)] ${
        danger ? 'text-[var(--red)]' : 'text-[var(--text-0)]'
      }`}
    >
      {children}
    </button>
  );
}
