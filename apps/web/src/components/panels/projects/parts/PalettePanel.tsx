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
    <div className="orch-card" style={{ height: 'fit-content' }}>
      <div className="orch-card-header"><div className="orch-card-title"><Layers size={14} /> Node palette</div></div>
      <div style={{ padding: 8 }}>
        <select
          className="orch-select"
          value={selectedId}
          onChange={(e) => onSelect(e.target.value)}
          style={{ marginBottom: 8 }}
        >
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>

        {PALETTE_CATEGORIES.map((category) => {
          const items = PALETTE_ITEMS.filter((i) => i.category === category);
          if (items.length === 0) return null;
          return (
            <div key={category}>
              <div style={{ fontSize: 10.5, color: 'var(--text-3)', fontWeight: 700, textTransform: 'uppercase', padding: '8px 4px 4px' }}>
                {category}
              </div>
              {items.map((item) => (
                <div
                  key={item.type}
                  className="orch-row"
                  style={{ padding: 8, border: 'none', borderRadius: 6, cursor: 'grab' }}
                  draggable
                  onDragStart={(e) => onDragStart(e, item.type, item.label)}
                >
                  <div className="orch-row-icon" style={{ width: 26, height: 26, background: `${item.color}22`, color: item.color }}>
                    {item.icon}
                  </div>
                  <div className="orch-row-main"><div className="orch-row-title" style={{ fontSize: 12.5 }}>{item.label}</div></div>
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
      <div style={{ fontSize: 10.5, color: 'var(--text-3)', fontWeight: 700, textTransform: 'uppercase', padding: '8px 4px 4px' }}>{title}</div>
      {children}
    </>
  );
}

