import { useEffect, useMemo, useRef, useState } from 'react';
import type { Agent, Skill } from '@lofiaistudio/shared';
import { Input } from '@/components/ui/input';
import { filterPaletteEntries, groupPaletteEntries, PALETTE_ENTRIES, type PaletteEntry } from '../../nodeCatalog';
import { nodeIcon } from '../../nodeCard';

export interface PickerEntry extends PaletteEntry {
  /** Config a concrete entry carries (a skill id, an agent id + role). */
  config?: Record<string, unknown>;
}

/** A picker row, ready for `editor.addNode`. */
export interface PickerSelection {
  type: string;
  label: string;
  config: Record<string, unknown>;
}

interface NodePickerProps {
  /** Screen position inside the canvas stage. */
  anchor: { left: number; top: number };
  skills: Skill[];
  agents: Agent[];
  onPick: (selection: PickerSelection) => void;
  onClose: () => void;
}

/**
 * The node picker: the mock's `#pk` search panel.
 *
 * Replaces the old palette's seven per-category dropdowns. The generic rows come
 * from `nodeCatalog`'s `PALETTE_ENTRIES`; `skill` and `agent.ref` are replaced by
 * one row per installed skill and per agent, so picking a skill really picks that
 * skill (the old palette's behaviour) rather than a placeholder.
 *
 * Query and highlight are colocated here — only this component reads them. The
 * anchor and the open flag belong to the canvas, which owns the trigger points.
 */
export function NodePicker({ anchor, skills, agents, onPick, onClose }: NodePickerProps) {
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const entries = useMemo<PickerEntry[]>(() => {
    const generic = PALETTE_ENTRIES.filter((entry) => entry.type !== 'skill' && entry.type !== 'agent.ref');
    const needle = query.trim().toLowerCase();
    const matchesLabel = (label: string) => !needle || label.toLowerCase().includes(needle);

    const skillEntries: PickerEntry[] = skills
      .filter((skill) => skill.enabled)
      .map((skill) => ({ type: 'skill', label: skill.name, category: 'skill', config: { skillId: skill.id } }));

    const agentEntries: PickerEntry[] = agents.map((agent) => ({
      type: 'agent.ref',
      label: agent.name,
      category: 'agent',
      config: { agentId: agent.id, role: agent.role },
    }));

    return [
      ...filterPaletteEntries(generic, query),
      ...skillEntries.filter((entry) => matchesLabel(entry.label)),
      ...agentEntries.filter((entry) => matchesLabel(entry.label)),
    ];
  }, [agents, query, skills]);

  const groups = useMemo(() => groupPaletteEntries(entries), [entries]);
  /** The flat order the arrow keys walk — the same order the sections render in. */
  const flat = useMemo(() => groups.flatMap((group) => group.items), [groups]);

  useEffect(() => {
    setHighlight((current) => Math.min(current, Math.max(0, flat.length - 1)));
  }, [flat.length]);

  const pick = (entry: PickerEntry | undefined) => {
    if (!entry) return;
    onPick({ type: entry.type, label: entry.label, config: entry.config ?? {} });
  };

  return (
    <div
      role="dialog"
      aria-label="Add a node"
      data-testid="node-picker"
      className="absolute z-20 flex max-h-[420px] w-[300px] flex-col overflow-hidden rounded-[14px] border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]"
      style={{ left: anchor.left, top: anchor.top }}
    >
      <Input
        ref={inputRef}
        className="rounded-none border-x-0 border-t-0 border-b-[var(--border-c)] bg-transparent"
        placeholder="Search nodes…"
        aria-label="Search nodes"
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
            <h5 className="mx-2.5 mb-0.5 mt-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-3)]">
              {group.label}
            </h5>
            {group.items.map((entry) => {
              const index = flat.indexOf(entry);
              const Icon = nodeIcon(entry.type);
              return (
                <button
                  key={`${entry.type}:${entry.label}`}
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
