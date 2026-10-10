import { useState } from 'react';
import { X } from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import type { Agent } from '@lofiaistudio/shared';
import { MAX_MAX_ROUNDS, MAX_MAX_TURNS, MIN_MAX_ROUNDS, MIN_MAX_TURNS } from '@lofiaistudio/shared';
import { defaultRoomLimits, toggleId, validateRoomDraft, type RoomDraft } from '@/lib/groupChat/roomConfig';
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
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-[460px] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <Dialog.Title className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
              Create Group Room
            </Dialog.Title>
            <Dialog.Description className="sr-only">
              Name the room, choose a conversation mode and pick the agents that take part.
            </Dialog.Description>
            <Dialog.Close asChild>
              <button className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]">
                <X size={16} />
              </button>
            </Dialog.Close>
          </div>
          <div className="flex flex-col gap-3 p-4">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              type="text"
              aria-label="Room name"
              value={draft.name}
              onChange={(e) => patch({ name: e.target.value })}
              placeholder="Room name..."
            />
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              type="text"
              aria-label="Room description"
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
                <label className="mb-1.5 block text-xs font-semibold text-[var(--text-1)]">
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
                  <label className="mb-1.5 block text-xs font-semibold text-[var(--text-1)]">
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
                  <label className="mb-1.5 block text-xs font-semibold text-[var(--text-1)]">
                    Jury Agents ({draft.juryAgentIds.length} selected)
                  </label>
                  <AgentPicker
                    agents={agents}
                    selectedIds={draft.juryAgentIds}
                    onToggle={(id) => patch({ juryAgentIds: toggleId(draft.juryAgentIds, id) })}
                    disabledIds={draft.judgeAgentId ? [draft.judgeAgentId] : []}
                    maxHeight={180}
                  />
                  <div className="mt-1 text-[11px] text-[var(--text-3)]">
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

            {error && <div className="text-xs text-[var(--red,#e5484d)]">{error}</div>}

            <div className="mt-2 flex justify-end gap-2">
              <Dialog.Close asChild>
                <button className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors">
                  Cancel
                </button>
              </Dialog.Close>
              <button
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                onClick={() => onCreate(draft)}
                disabled={Boolean(error)}
              >
                Create Room
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
