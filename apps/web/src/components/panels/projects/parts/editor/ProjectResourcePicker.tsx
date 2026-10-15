import { useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectNodeType } from '@lofiaistudio/shared';
import { Input } from '@/components/ui/input';
import {
  filterProjectPaletteEntries,
  groupProjectPaletteEntries,
  PROJECT_PALETTE_ENTRIES,
  type ProjectPaletteEntry,
} from '../../projectCatalog';
import { projectNodeIcon } from '../../projectNodeCard';

/** A picker row, ready for `editor.addNode`. */
export interface PickerSelection {
  type: ProjectNodeType;
  label: string;
}

interface ProjectResourcePickerProps {
  /** Screen position inside the canvas stage. */
  anchor: { left: number; top: number };
  onPick: (selection: PickerSelection) => void;
  onClose: () => void;
}

/**
 * The resource picker: the mock's `#pk` search panel, replacing the old
 * always-visible drag palette.
 *
 * Rows come from `projectCatalog`'s derived `PROJECT_PALETTE_ENTRIES`, so a new
 * node type appears here the moment it is added to the catalogue. Query and
 * highlight are colocated — only this component reads them; the anchor and the
 * open flag belong to the canvas, which owns the trigger points.
 */
export function ProjectResourcePicker({ anchor, onPick, onClose }: ProjectResourcePickerProps) {
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const groups = useMemo(
    () => groupProjectPaletteEntries(filterProjectPaletteEntries(PROJECT_PALETTE_ENTRIES, query)),
    [query],
  );
  /** The flat order the arrow keys walk — the same order the sections render in. */
  const flat = useMemo(() => groups.flatMap((group) => group.items), [groups]);

  useEffect(() => {
    setHighlight((current) => Math.min(current, Math.max(0, flat.length - 1)));
  }, [flat.length]);

  const pick = (entry: ProjectPaletteEntry | undefined) => {
    if (!entry) return;
    onPick({ type: entry.type, label: entry.label });
  };

  return (
    <div
      role="dialog"
      aria-label="Add a resource"
      data-testid="project-resource-picker"
      className="absolute z-20 flex max-h-[430px] w-[300px] flex-col overflow-hidden rounded-[14px] border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]"
      style={{ left: anchor.left, top: anchor.top }}
    >
      <Input
        ref={inputRef}
        className="rounded-none border-x-0 border-t-0 border-b-[var(--border-c)] bg-transparent"
        placeholder="Search resources…"
        aria-label="Search resources"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            onClose();
          } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            setHighlight((current) => Math.min(current + 1, flat.length - 1));
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setHighlight((current) => Math.max(current - 1, 0));
          } else if (event.key === 'Enter') {
            event.preventDefault();
            pick(flat[highlight]);
          }
        }}
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-1">
        {groups.length === 0 && <p className="p-3.5 text-xs text-[var(--text-3)]">No matches</p>}
        {groups.map((group) => (
          <div key={group.category}>
            <h3 className="mx-2.5 mb-0.5 mt-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-3)]">
              {group.label}
            </h3>
            {group.items.map((entry) => {
              const index = flat.indexOf(entry);
              const Icon = projectNodeIcon(entry.type);
              return (
                <button
                  key={entry.type}
                  type="button"
                  onMouseEnter={() => setHighlight(index)}
                  onClick={() => pick(entry)}
                  className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors ${
                    index === highlight ? 'bg-[var(--accent)]/15' : 'hover:bg-[var(--bg-3)]'
                  }`}
                >
                  <span
                    className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-[7px] text-white"
                    style={{ background: group.color }}
                  >
                    <Icon size={13} />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                  <small className="shrink-0 font-mono text-[11px] text-[var(--text-3)]">{entry.type}</small>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
