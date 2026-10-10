import type { Project } from '@lofiaistudio/shared';
import { Layers } from 'lucide-react';
import type React from 'react';
import { PALETTE_ITEMS, PALETTE_CATEGORIES } from './projectShared';

// ─── Palette Panel ──────────────────────────────────────────────────────────────

export function PalettePanel({
  projects,
  selectedId,
  onSelect,
}: {
  projects: Project[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const onDragStart = (event: React.DragEvent, nodeType: string, label: string) => {
    event.dataTransfer.setData('application/reactflow', `${nodeType}::${label}`);
    event.dataTransfer.effectAllowed = 'move';
  };

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors h-fit">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          <Layers size={14} /> Node palette
        </div>
      </div>
      <div className="p-2">
        <select
          className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors mb-2"
          value={selectedId}
          onChange={(e) => onSelect(e.target.value)}
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        {PALETTE_CATEGORIES.map((category) => {
          const items = PALETTE_ITEMS.filter((i) => i.category === category);
          if (items.length === 0) return null;
          return (
            <div key={category}>
              <div className="px-1 pb-1 pt-2 text-[10.5px] font-bold uppercase text-[var(--text-3)]">{category}</div>
              {items.map((item) => (
                <div
                  key={item.type}
                  className="flex cursor-grab items-center gap-3 rounded-md border-none p-2"
                  draggable
                  onDragStart={(e) => onDragStart(e, item.type, item.label)}
                >
                  <div
                    className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-lg"
                    style={{ background: `${item.color}22`, color: item.color }}
                  >
                    {item.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[12.5px] font-semibold">{item.label}</div>
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Helper Components ──────────────────────────────────────────────────────────

export function PaletteSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <div className="px-1 pb-1 pt-2 text-[10.5px] font-bold uppercase text-[var(--text-3)]">{title}</div>
      {children}
    </>
  );
}
