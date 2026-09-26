import { useState } from 'react';
import { X } from 'lucide-react';
import type { Agent } from '@lofiaistudio/shared';
import { MAX_MAX_ROUNDS, MAX_MAX_TURNS, MIN_MAX_ROUNDS, MIN_MAX_TURNS } from '@lofiaistudio/shared';
import {
  defaultRoomLimits,
  toggleId,
  validateRoomDraft,
  type RoomDraft,
} from '@/lib/groupChat/roomConfig';
import { AgentPicker } from './AgentPicker';
import { LimitSlider, RoomModeToggle } from './RoomModeToggle';

/**
 * Create-room dialog. Owns its draft state; the caller turns the validated
 * draft into a persisted room (roster + config).
 */
export function CreateRoomDialog({
  agents,
  onCreate,
  onClose,
}: {
  agents: Agent[];
  onCreate: (draft: RoomDraft) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<RoomDraft>(() => ({
    name: '',
    description: '',
    mode: 'round-robin',
    agentIds: [],
    judgeAgentId: null,
    juryAgentIds: [],
    ...defaultRoomLimits(),
  }));

  const patch = (changes: Partial<RoomDraft>) => setDraft((prev) => ({ ...prev, ...changes }));
  const error = validateRoomDraft(draft);
  const isJudgeJury = draft.mode === 'judge-jury';

  const selectJudge = (agentId: string) =>
    patch({
      judgeAgentId: draft.judgeAgentId === agentId ? null : agentId,
      juryAgentIds: draft.juryAgentIds.filter((id) => id !== agentId),
    });

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'rgba(0,0,0,0.5)',
      }}
    >
      <div className="orch-card" style={{ width: 460, maxHeight: '85vh', overflow: 'auto' }}>
        <div className="orch-card-header">
          <div className="orch-card-title">Create Group Room</div>
          <button className="orch-icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <input
            className="orch-input"
            type="text"
            value={draft.name}
            onChange={(e) => patch({ name: e.target.value })}
            placeholder="Room name..."
          />
          <input
            className="orch-input"
            type="text"
            value={draft.description}
            onChange={(e) => patch({ description: e.target.value })}
            placeholder="Description (optional)..."
          />

          <RoomModeToggle
            mode={draft.mode}
            onChange={(mode) => patch({ mode, judgeAgentId: mode === 'round-robin' ? null : draft.judgeAgentId })}
          />

          {!isJudgeJury && (
            <div>
              <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', marginBottom: 6, display: 'block' }}>
                Select Agents ({draft.agentIds.length} selected)
              </label>
              <AgentPicker
                agents={agents}
                selectedIds={draft.agentIds}
                onToggle={(id) => patch({ agentIds: toggleId(draft.agentIds, id) })}
              />
            </div>
          )}

          {isJudgeJury && (
            <>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', marginBottom: 6, display: 'block' }}>
                  Judge Agent {draft.judgeAgentId ? '(1 selected)' : '(select one)'}
                </label>
                <AgentPicker
                  agents={agents}
                  selectedIds={draft.judgeAgentId ? [draft.judgeAgentId] : []}
                  onToggle={selectJudge}
                  maxHeight={150}
                  emptyMessage="No agents available. Create agents first in the Agents panel."
                />
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', marginBottom: 6, display: 'block' }}>
                  Jury Agents ({draft.juryAgentIds.length} selected)
                </label>
                <AgentPicker
                  agents={agents}
                  selectedIds={draft.juryAgentIds}
                  onToggle={(id) => patch({ juryAgentIds: toggleId(draft.juryAgentIds, id) })}
                  disabledIds={draft.judgeAgentId ? [draft.judgeAgentId] : []}
                  maxHeight={180}
                />
                <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>
                  The Judge decides which juror speaks next, in whatever order it chooses.
                </div>
              </div>

              <LimitSlider
                label="Max Review Cycles"
                min={MIN_MAX_ROUNDS}
                max={MAX_MAX_ROUNDS}
                value={draft.maxRounds}
                onChange={(maxRounds) => patch({ maxRounds })}
                hint={`The Judge reviews the jury up to ${draft.maxRounds} time${draft.maxRounds !== 1 ? 's' : ''}.`}
              />
              <LimitSlider
                label="Max Total Messages (judge + jury)"
                min={MIN_MAX_TURNS}
                max={MAX_MAX_TURNS}
                value={draft.maxTurns}
                onChange={(maxTurns) => patch({ maxTurns })}
                hint="Hard cap — the conversation stops once it is reached."
              />
            </>
          )}

          {error && (
            <div style={{ fontSize: 12, color: 'var(--red, #e5484d)' }}>{error}</div>
          )}

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
            <button className="orch-btn" onClick={onClose}>Cancel</button>
            <button className="orch-btn primary" onClick={() => onCreate(draft)} disabled={Boolean(error)}>
              Create Room
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
