import { useState, useRef, useEffect, useMemo } from 'react';
import { useCollection } from '@/lib/queries/collections';
import type { Workflow as WorkflowType } from '@lofiaistudio/shared';
import { Play, Cpu, Wrench, GitBranch, Bell, Layers, Users, Workflow } from 'lucide-react';
import type { ReactNode } from 'react';

interface CategoryButtonDef {
  label: string;
  color: string;
  icon: ReactNode;
  items: Array<{ type: string; label: string; preset?: Record<string, unknown> }>;
}

export function PalettePanel({
  workflows,
  selectedId,
  onSelect,
  onAddNode,
}: {
  workflows: WorkflowType[];
  selectedId: string;
  onSelect: (id: string) => void;
  onAddNode: (type: string, label: string, config?: Record<string, unknown>) => void;
}) {
  const { data: skills = [] } = useCollection('skills');
  const { data: allWf = [] } = useCollection('workflows');
  const { data: agents = [] } = useCollection('agents');
  const enabledSkills = skills.filter((s) => s.enabled);
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    if (!openDropdown) return;
    const handler = (e: MouseEvent) => {
      const target = e.target;
      if (dropdownRef.current && target instanceof Node && !dropdownRef.current.contains(target)) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [openDropdown]);

  const categoryButtons: CategoryButtonDef[] = useMemo(() => [
    {
      label: 'Trigger', color: '#28a745', icon: <Play size={13} />,
      items: [
        { type: 'trigger.manual', label: 'Manual Trigger' },
        { type: 'trigger.schedule', label: 'Schedule (Cron)' },
      ],
    },
    {
      label: 'Model', color: '#e83e8c', icon: <Cpu size={13} />,
      items: [
        { type: 'model.text', label: 'Text LLM' },
        { type: 'model.image', label: 'Image Gen' },
        { type: 'model.video', label: 'Video Gen' },
        { type: 'model.audio.tts', label: 'Voice Synth' },
        { type: 'model.audio.stt', label: 'Speech-to-Text' },
      ],
    },
    {
      label: 'Skill', color: '#6f42c1', icon: <Wrench size={13} />,
      items: enabledSkills.length > 0
        ? enabledSkills.map((s) => ({ type: 'skill', label: s.name, preset: { skillId: s.id } }))
        : [{ type: 'skill', label: 'No skills installed', preset: {} }],
    },
    {
      label: 'Logic', color: '#0dcaf0', icon: <GitBranch size={13} />,
      items: [
        { type: 'logic.branch', label: 'Branch/Conditional' },
        { type: 'logic.loop', label: 'Loop/Foreach' },
        { type: 'logic.transform', label: 'Transform' },
        { type: 'logic.merge', label: 'Merge/Join' },
      ],
    },
    {
      label: 'Output', color: '#ffc658', icon: <Bell size={13} />,
      items: [
        { type: 'output.toast', label: 'Toast Notification' },
        { type: 'output.note', label: 'Note' },
        { type: 'output.file', label: 'Save to File' },
        { type: 'output.database', label: 'Save to Database' },
        { type: 'output.email', label: 'Email' },
      ],
    },
    {
      label: 'Utility', color: '#6c757d', icon: <Layers size={13} />,
      items: [
        { type: 'utility.comment', label: 'Comment' },
        { type: 'utility.subworkflow', label: 'Sub-workflow' },
        { type: 'utility.http', label: 'HTTP Request' },
      ],
    },
    {
      label: 'Agent', color: '#e83e8c', icon: <Users size={13} />,
      items: agents.length > 0
        ? agents.map((a) => ({ type: 'agent.ref', label: a.name, preset: { agentId: a.id, role: a.role } }))
        : [{ type: 'agent.ref', label: 'No agents created', preset: {} }],
    },
  ], [enabledSkills, agents]);

  const handleSelectItem = (buttonKey: string, item: { type: string; label: string; preset?: Record<string, unknown> }) => {
    setOpenDropdown(null);
    onAddNode(item.type, item.label, item.preset ?? {});
  };

  return (
    <div className="orch-card" style={{ height: 'fit-content' }}>
      <div className="orch-card-header"><div className="orch-card-title"><Workflow size={14} /> Node palette</div></div>
      <div style={{ padding: 8 }} ref={dropdownRef}>
        <select
          className="orch-select"
          value={selectedId}
          onChange={(e) => onSelect(e.target.value)}
          style={{ marginBottom: 8 }}
        >
          {workflows.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>

        {categoryButtons.map((btn) => (
          <div key={btn.label} style={{ position: 'relative', marginBottom: 4 }}>
            <button
              className="orch-btn"
              style={{
                width: '100%',
                justifyContent: 'flex-start',
                gap: 8,
                padding: '6px 10px',
                fontSize: 12.5,
                border: `1px solid ${btn.color}44`,
                background: `${btn.color}11`,
                color: 'var(--text-1)',
                textAlign: 'left',
              }}
              onClick={() => setOpenDropdown(openDropdown === btn.label ? null : btn.label)}
            >
              <span style={{ color: btn.color }}>{btn.icon}</span>
              <span>+ Add {btn.label} Node</span>
              <span style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--text-3)' }}>{btn.items.length}</span>
            </button>

            {openDropdown === btn.label && (
              <div
                style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  right: 0,
                  zIndex: 100,
                  background: 'var(--bg-2)',
                  border: '1px solid var(--border-c)',
                  borderRadius: 6,
                  boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
                  maxHeight: 200,
                  overflowY: 'auto',
                }}
              >
                {btn.items.map((item) => (
                  <div
                    key={item.type + item.label}
                    className="orch-row"
                    style={{
                      padding: '6px 10px',
                      border: 'none',
                      borderRadius: 0,
                      cursor: 'pointer',
                      fontSize: 12,
                    }}
                    onClick={() => handleSelectItem(btn.label, item)}
                  >
                    <div
                      className="orch-row-icon"
                      style={{ width: 22, height: 22, background: `${btn.color}22`, color: btn.color, fontSize: 11 }}
                    >
                      {btn.icon}
                    </div>
                    <div className="orch-row-main">
                      <div className="orch-row-title" style={{ fontSize: 12 }}>{item.label}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}