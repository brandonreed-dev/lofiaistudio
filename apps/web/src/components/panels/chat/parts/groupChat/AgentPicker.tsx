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
    <div className="flex flex-col gap-0.5 overflow-auto" style={{ maxHeight }}>
      {agents.length === 0 && (
        <div className="p-3 text-center text-[13px] text-[var(--text-2)]">
          {emptyMessage}
        </div>
      )}
      {agents.map((agent) => {
        const selected = selectedIds.includes(agent.id);
        const disabled = disabledIds.includes(agent.id);
        return (
          <div
            key={agent.id}
            className="flex cursor-pointer items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors hover:bg-[var(--bg-2)] last:border-b-0"
            style={{
              cursor: disabled ? 'not-allowed' : 'pointer',
              opacity: disabled ? 0.45 : 1,
              background: selected ? 'var(--bg-4)' : undefined,
            }}
            onClick={() => {
              if (!disabled) onToggle(agent.id);
            }}
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)]">
              <AgentAvatar agent={agent} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-[13px] font-semibold">{agent.name}</div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-2)]">{agent.role}</div>
            </div>
            {selected && <div className="text-sm text-[var(--accent)]">✓</div>}
          </div>
        );
      })}
    </div>
  );
}
