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

  const categoryButtons: CategoryButtonDef[] = useMemo(
    () => [
      {
        label: 'Trigger',
        color: '#28a745',
        icon: <Play size={13} />,
        items: [
          { type: 'trigger.manual', label: 'Manual Trigger' },
          { type: 'trigger.schedule', label: 'Schedule (Cron)' },
        ],
      },
      {
        label: 'Model',
        color: '#e83e8c',
        icon: <Cpu size={13} />,
        items: [
          { type: 'model.text', label: 'Text LLM' },
          { type: 'model.image', label: 'Image Gen' },
          { type: 'model.video', label: 'Video Gen' },
          { type: 'model.audio.tts', label: 'Voice Synth' },
          { type: 'model.audio.stt', label: 'Speech-to-Text' },
        ],
      },
      {
        label: 'Skill',
        color: '#6f42c1',
        icon: <Wrench size={13} />,
        items:
          enabledSkills.length > 0
            ? enabledSkills.map((s) => ({ type: 'skill', label: s.name, preset: { skillId: s.id } }))
            : [{ type: 'skill', label: 'No skills installed', preset: {} }],
      },
      {
        label: 'Logic',
        color: '#0dcaf0',
        icon: <GitBranch size={13} />,
        items: [
          { type: 'logic.branch', label: 'Branch/Conditional' },
          { type: 'logic.loop', label: 'Loop/Foreach' },
          { type: 'logic.transform', label: 'Transform' },
          { type: 'logic.merge', label: 'Merge/Join' },
        ],
      },
      {
        label: 'Output',
        color: '#ffc658',
        icon: <Bell size={13} />,
        items: [
          { type: 'output.toast', label: 'Toast Notification' },
          { type: 'output.note', label: 'Note' },
          { type: 'output.file', label: 'Save to File' },
          { type: 'output.database', label: 'Save to Database' },
          { type: 'output.email', label: 'Email' },
        ],
      },
      {
        label: 'Utility',
        color: '#6c757d',
        icon: <Layers size={13} />,
        items: [
          { type: 'utility.comment', label: 'Comment' },
          { type: 'utility.subworkflow', label: 'Sub-workflow' },
          { type: 'utility.http', label: 'HTTP Request' },
        ],
      },
      {
        label: 'Agent',
        color: '#e83e8c',
        icon: <Users size={13} />,
        items:
          agents.length > 0
            ? agents.map((a) => ({ type: 'agent.ref', label: a.name, preset: { agentId: a.id, role: a.role } }))
            : [{ type: 'agent.ref', label: 'No agents created', preset: {} }],
      },
    ],
    [enabledSkills, agents],
  );

  const handleSelectItem = (item: { type: string; label: string; preset?: Record<string, unknown> }) => {
    setOpenDropdown(null);
    onAddNode(item.type, item.label, item.preset ?? {});
  };

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors h-fit">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          <Workflow size={14} /> Node palette
        </div>
      </div>
      <div className="p-2" ref={dropdownRef}>
        <select
          className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors mb-2"
          value={selectedId}
          onChange={(e) => onSelect(e.target.value)}
        >
          {workflows.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>

        {categoryButtons.map((btn) => (
          <div key={btn.label} className="relative mb-1">
            <button
              className="inline-flex h-8 w-full cursor-pointer items-center justify-start gap-2 whitespace-nowrap rounded-md px-2.5 py-1.5 text-left text-[12.5px] font-semibold text-[var(--text-1)] transition-colors"
              style={{
                border: `1px solid ${btn.color}44`,
                background: `${btn.color}11`,
              }}
              onClick={() => setOpenDropdown(openDropdown === btn.label ? null : btn.label)}
            >
              <span style={{ color: btn.color }}>{btn.icon}</span>
              <span>+ Add {btn.label} Node</span>
              <span className="ml-auto text-[10px] text-[var(--text-3)]">{btn.items.length}</span>
            </button>

            {openDropdown === btn.label && (
              <div className="absolute left-0 right-0 top-full z-[100] max-h-[200px] overflow-y-auto rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] shadow-[0_8px_24px_rgba(0,0,0,0.3)]">
                {btn.items.map((item) => (
                  <div
                    key={item.type + item.label}
                    className="flex cursor-pointer items-center gap-3 rounded-none border-none px-2.5 py-1.5 text-xs"
                    onClick={() => handleSelectItem(item)}
                  >
                    <div
                      className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-lg text-[11px]"
                      style={{ background: `${btn.color}22`, color: btn.color }}
                    >
                      {btn.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs font-semibold">{item.label}</div>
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
