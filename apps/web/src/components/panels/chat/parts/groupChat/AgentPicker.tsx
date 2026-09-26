import type { Agent } from '@lofiaistudio/shared';

/** Round avatar chip used by every agent list in the group-chat panel. */
export function AgentAvatar({ agent, size = 22 }: { agent: Agent; size?: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        background: `linear-gradient(135deg, ${agent.colorA}, ${agent.colorB})`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: Math.max(8, Math.round(size / 2.4)),
        fontWeight: 700,
        color: 'white',
      }}
    >
      {agent.avatar}
    </div>
  );
}

export interface AgentPickerProps {
  agents: Agent[];
  /** Currently selected ids (single- or multi-select depending on the caller). */
  selectedIds: string[];
  onToggle: (agentId: string) => void;
  /** Ids rendered greyed out and unclickable (e.g. the current Judge). */
  disabledIds?: string[];
  emptyMessage?: string;
  maxHeight?: number;
}

/**
 * Selectable agent list shared by the create-room dialog, the room settings
 * dialog and the add-agent dialog.
 */
export function AgentPicker({
  agents,
  selectedIds,
  onToggle,
  disabledIds = [],
  emptyMessage = 'No agents available. Create agents first in the Agents panel.',
  maxHeight = 240,
}: AgentPickerProps) {
  return (
    <div style={{ maxHeight, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
      {agents.length === 0 && (
        <div style={{ padding: 12, textAlign: 'center', color: 'var(--text-2)', fontSize: 13 }}>
          {emptyMessage}
        </div>
      )}
      {agents.map((agent) => {
        const selected = selectedIds.includes(agent.id);
        const disabled = disabledIds.includes(agent.id);
        return (
          <div
            key={agent.id}
            className="orch-row"
            style={{
              cursor: disabled ? 'not-allowed' : 'pointer',
              opacity: disabled ? 0.45 : 1,
              background: selected ? 'var(--bg-4)' : undefined,
            }}
            onClick={() => {
              if (!disabled) onToggle(agent.id);
            }}
          >
            <div className="orch-row-icon">
              <AgentAvatar agent={agent} />
            </div>
            <div className="orch-row-main">
              <div className="orch-row-title" style={{ fontSize: 13 }}>{agent.name}</div>
              <div className="orch-row-sub" style={{ fontSize: 11 }}>{agent.role}</div>
            </div>
            {selected && <div style={{ color: 'var(--accent)', fontSize: 14 }}>✓</div>}
          </div>
        );
      })}
    </div>
  );
}
