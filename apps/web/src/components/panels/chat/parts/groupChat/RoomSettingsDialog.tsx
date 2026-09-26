import { Settings, X } from 'lucide-react';
import type { Agent, GroupChatRoom } from '@lofiaistudio/shared';
import { MAX_MAX_ROUNDS, MAX_MAX_TURNS, MIN_MAX_ROUNDS, MIN_MAX_TURNS } from '@lofiaistudio/shared';
import { useGroupChatStore } from '@/stores';
import { resolveRoomConfig, toggleId } from '@/lib/groupChat/roomConfig';
import { AgentAvatar, AgentPicker } from './AgentPicker';
import { LimitSlider, RoomModeToggle } from './RoomModeToggle';

/**
 * Room settings. Edits are applied straight to the store (no draft), matching
 * the previous inline dialog's behavior for conversation rounds.
 */
export function RoomSettingsDialog({
  room,
  agents,
  onClose,
}: {
  room: GroupChatRoom;
  agents: Agent[];
  onClose: () => void;
}) {
  const conversationRounds = useGroupChatStore((s) => s.conversationRounds);
  const setConversationRounds = useGroupChatStore((s) => s.setConversationRounds);
  const setRoomMode = useGroupChatStore((s) => s.setRoomMode);
  const setRoomJudge = useGroupChatStore((s) => s.setRoomJudge);
  const setRoomJury = useGroupChatStore((s) => s.setRoomJury);
  const setRoomLimits = useGroupChatStore((s) => s.setRoomLimits);

  const config = resolveRoomConfig(room);
  const isJudgeJury = config.mode === 'judge-jury';
  const roomAgents = agents.filter((a) => room.agentIds.includes(a.id));
  const incomplete = isJudgeJury && (!config.judgeAgentId || config.juryAgentIds.length === 0);

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'rgba(0,0,0,0.5)',
      }}
    >
      <div className="orch-card" style={{ width: 440, maxHeight: '85vh', overflow: 'auto' }}>
        <div className="orch-card-header">
          <div className="orch-card-title">
            <Settings size={14} /> Room Settings
          </div>
          <button className="orch-icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <RoomModeToggle mode={config.mode} onChange={(mode) => setRoomMode(room.id, mode)} />

          {!isJudgeJury && (
            <>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', display: 'block', marginBottom: 6 }}>
                  Conversation Rounds
                </label>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    step={1}
                    value={conversationRounds}
                    onChange={(e) => setConversationRounds(parseInt(e.target.value, 10))}
                    style={{ flex: 1 }}
                  />
                  <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--accent)', minWidth: 24, textAlign: 'center' }}>
                    {conversationRounds}
                  </span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>
                  {conversationRounds === 1
                    ? 'Each agent will speak once per message.'
                    : `Each agent will speak ${conversationRounds} times per message, enabling multi-turn debate.`}
                </div>
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', display: 'block', marginBottom: 4 }}>
                  Turn Order
                </label>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {roomAgents.map((agent, i) => (
                    <span key={agent.id} className="orch-chip purple" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <AgentAvatar agent={agent} size={14} />
                      {i + 1}. {agent.name}
                    </span>
                  ))}
                </div>
              </div>
            </>
          )}

          {isJudgeJury && (
            <>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', marginBottom: 6, display: 'block' }}>
                  Judge Agent
                </label>
                <AgentPicker
                  agents={agents}
                  selectedIds={config.judgeAgentId ? [config.judgeAgentId] : []}
                  onToggle={(id) => setRoomJudge(room.id, config.judgeAgentId === id ? null : id)}
                  maxHeight={150}
                />
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', marginBottom: 6, display: 'block' }}>
                  Jury Agents ({config.juryAgentIds.length} selected)
                </label>
                <AgentPicker
                  agents={agents}
                  selectedIds={config.juryAgentIds}
                  onToggle={(id) => setRoomJury(room.id, toggleId(config.juryAgentIds, id))}
                  disabledIds={config.judgeAgentId ? [config.judgeAgentId] : []}
                  maxHeight={180}
                />
              </div>

              <LimitSlider
                label="Max Review Cycles"
                min={MIN_MAX_ROUNDS}
                max={MAX_MAX_ROUNDS}
                value={config.maxRounds}
                onChange={(maxRounds) => setRoomLimits(room.id, { maxRounds, maxTurns: config.maxTurns })}
              />
              <LimitSlider
                label="Max Total Messages (judge + jury)"
                min={MIN_MAX_TURNS}
                max={MAX_MAX_TURNS}
                value={config.maxTurns}
                onChange={(maxTurns) => setRoomLimits(room.id, { maxRounds: config.maxRounds, maxTurns })}
              />

              {incomplete && (
                <div style={{ fontSize: 12, color: 'var(--red, #e5484d)' }}>
                  Pick a Judge and at least one juror — until then this room runs as round-robin.
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
