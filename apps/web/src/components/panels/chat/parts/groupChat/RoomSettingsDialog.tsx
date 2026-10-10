import { Settings, X } from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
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
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-[440px] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <Dialog.Title className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
              <Settings size={14} /> Room Settings
            </Dialog.Title>
            <Dialog.Description className="sr-only">
              Change this room&apos;s conversation mode, participants and limits.
            </Dialog.Description>
            <Dialog.Close asChild>
              <button
                className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </Dialog.Close>
          </div>
          <div className="flex flex-col gap-3.5 p-4">
            <RoomModeToggle mode={config.mode} onChange={(mode) => setRoomMode(room.id, mode)} />

            {!isJudgeJury && (
              <>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[var(--text-1)]">Conversation Rounds</label>
                  <div className="flex items-center gap-2.5">
                    <input
                      type="range"
                      min={1}
                      max={10}
                      step={1}
                      value={conversationRounds}
                      onChange={(e) => setConversationRounds(parseInt(e.target.value, 10))}
                    />
                    <span className="min-w-[24px] text-center text-sm font-bold text-[var(--accent)]">
                      {conversationRounds}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--text-3)]">
                    {conversationRounds === 1
                      ? 'Each agent will speak once per message.'
                      : `Each agent will speak ${conversationRounds} times per message, enabling multi-turn debate.`}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[var(--text-1)]">Turn Order</label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {roomAgents.map((agent, i) => (
                      <span
                        key={agent.id}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(124,92,255,0.2)] bg-[rgba(124,92,255,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]"
                      >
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
                  <label className="mb-1.5 block text-xs font-semibold text-[var(--text-1)]">Judge Agent</label>
                  <AgentPicker
                    agents={agents}
                    selectedIds={config.judgeAgentId ? [config.judgeAgentId] : []}
                    onToggle={(id) => setRoomJudge(room.id, config.judgeAgentId === id ? null : id)}
                    maxHeight={150}
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[var(--text-1)]">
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
                  <div className="text-xs text-[var(--red,#e5484d)]">
                    Pick a Judge and at least one juror — until then this room runs as round-robin.
                  </div>
                )}
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
