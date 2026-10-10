import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useCollection } from '@/lib/queries/collections';
import { useGroupChatStore } from '@/stores';
import { openGroupChatStream } from '@/lib/services/groupChatService';
import { Plus, Trash2, Settings, MessageSquare, Users, Send, Square, Bot, X, Gavel, Scale } from 'lucide-react';
import type { GroupChatMessage } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { formatTime } from '@/lib/format';
import {
  buildOrchestrationRequest,
  buildTurnProgressText,
  configForDraft,
  resolveRoomConfig,
  rosterForDraft,
  type RoomDraft,
} from '@/lib/groupChat/roomConfig';
import { AgentAvatar, AgentPicker } from './parts/groupChat/AgentPicker';
import { Textarea } from '@/components/ui/input';
import { CreateRoomDialog } from './parts/groupChat/CreateRoomDialog';
import { RoomSettingsDialog } from './parts/groupChat/RoomSettingsDialog';
import * as Dialog from '@radix-ui/react-dialog';
import { GROUP_CHAT_MODE_LABELS } from './parts/groupChat/RoomModeToggle';

export function GroupChatPanel() {
  const {
    rooms,
    currentRoomId,
    createRoom,
    deleteRoom,
    setCurrentRoom,
    addAgentToRoom,
    removeAgentFromRoom,
    addMessage,
    isGenerating,
    setIsGenerating,
    streamingContents,
    clearStreamingContents,
    setCurrentSpeakingAgent,
    setCurrentRound,
    setTotalRounds,
    setTurnProgress,
    setJudgeDecision,
    lastJudgeDecision,
    hydrateRooms,
    currentSpeakingAgentId,
    turnProgress,
  } = useGroupChatStore();

  const { data: agents = [] } = useCollection('agents');
  const [input, setInput] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [showAgentSelector, setShowAgentSelector] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  // Dispose handle for the in-flight group orchestration stream; closed on
  // unmount so late tokens never hit dead state.
  const groupStreamRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      groupStreamRef.current?.();
      groupStreamRef.current = null;
    },
    [],
  );

  // Restore persisted rooms once on mount.
  useEffect(() => {
    hydrateRooms();
  }, [hydrateRooms]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [rooms, streamingContents]);

  const currentRoom = currentRoomId ? rooms[currentRoomId] : null;
  const roomAgents = useMemo(() => {
    if (!currentRoom) return [];
    return agents.filter((a) => currentRoom.agentIds.includes(a.id));
  }, [currentRoom, agents]);

  const roomConfig = useMemo(() => (currentRoom ? resolveRoomConfig(currentRoom) : null), [currentRoom]);
  const isJudgeJury = roomConfig?.mode === 'judge-jury';
  const judgeAgent = useMemo(
    () => (roomConfig?.judgeAgentId ? (agents.find((a) => a.id === roomConfig.judgeAgentId) ?? null) : null),
    [agents, roomConfig],
  );
  const juryAgents = useMemo(
    () => (roomConfig ? roomAgents.filter((a) => roomConfig.juryAgentIds.includes(a.id)) : []),
    [roomAgents, roomConfig],
  );
  // The Judge presides over the bench; it is not one of its own jurors.
  const juryPool = useMemo(
    () => (judgeAgent ? roomAgents.filter((a) => a.id !== judgeAgent.id) : roomAgents),
    [roomAgents, judgeAgent],
  );

  const availableAgents = agents.filter((a) => !currentRoom || !currentRoom.agentIds.includes(a.id));

  const handleCreateRoom = useCallback(
    (draft: RoomDraft) => {
      createRoom(draft.name.trim(), draft.description.trim(), rosterForDraft(draft), configForDraft(draft));
      setShowCreate(false);
    },
    [createRoom],
  );

  const addAgentToCurrentRoom = (agentId: string) => {
    if (currentRoomId) {
      addAgentToRoom(currentRoomId, agentId);
    }
    setShowAgentSelector(false);
  };

  const removeAgentFromCurrentRoom = (agentId: string) => {
    if (currentRoomId) {
      removeAgentFromRoom(currentRoomId, agentId);
    }
  };

  const handleSend = useCallback(() => {
    if (!input.trim() || !currentRoomId || isGenerating) return;

    const userMessage: GroupChatMessage = {
      id: crypto.randomUUID(),
      roomId: currentRoomId,
      role: 'user',
      content: input.trim(),
      timestamp: new Date(),
    };
    addMessage(currentRoomId, userMessage);
    setInput('');
    setIsGenerating(true);
    clearStreamingContents();

    // Reset orchestrator display state
    setCurrentSpeakingAgent(null);
    setCurrentRound(0);
    setTotalRounds(0);
    setTurnProgress('');
    setJudgeDecision(null);

    // Build agent info for the orchestrator
    const room = useGroupChatStore.getState().rooms[currentRoomId];
    if (!room) return;

    const agentInfo = roomAgents.map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
      model: a.model,
      systemPrompt: a.systemPrompt,
      colorA: a.colorA,
      colorB: a.colorB,
      avatar: a.avatar,
      ...defined('avatarImageUrl', a.avatarImageUrl),
      skillIds: a.skillIds,
      workflowIds: a.workflowIds,
      capabilities: a.capabilities,
      project: a.project,
    }));

    // One shared builder decides the payload for both modes (round-robin vs
    // judge-jury with its judge/jury/budget fields).
    const config = resolveRoomConfig(room);
    const roundRobinRounds = useGroupChatStore.getState().conversationRounds;
    const request = buildOrchestrationRequest(room, agentInfo, roundRobinRounds);

    const finish = () => {
      setIsGenerating(false);
      clearStreamingContents();
      setCurrentSpeakingAgent(null);
      setTurnProgress('');
    };

    groupStreamRef.current = openGroupChatStream(request, {
      onTurnStarted: (turn) => {
        const store = useGroupChatStore.getState();
        const decision = store.lastJudgeDecision;
        store.setCurrentSpeakingAgent(turn.agentId);
        store.setCurrentRound(turn.round);
        store.setTotalRounds(turn.totalRounds);
        store.setTurnProgress(
          buildTurnProgressText({
            mode: config.mode,
            round: turn.round,
            totalRounds: turn.totalRounds,
            turnIndex: turn.turnIndex,
            totalAgents: turn.totalAgents,
            ...defined('maxTurns', config.mode === 'judge-jury' ? config.maxTurns : undefined),
            ...defined('decidedAgentName', decision?.agentName ?? undefined),
            ...defined('decisionReason', decision?.reason),
          }),
        );
        // The placeholder reuses the server-minted message id so tokens
        // attach to exactly this message — otherwise every empty
        // placeholder of the same agent renders the same in-flight text.
        const agent = roomAgents.find((a) => a.id === turn.agentId);
        store.addMessage(turn.roomId, {
          id: turn.messageId,
          roomId: turn.roomId,
          role: 'assistant',
          agentId: turn.agentId,
          agentName: turn.agentName,
          ...defined('agentColor', agent ? `linear-gradient(135deg, ${agent.colorA}, ${agent.colorB})` : undefined),
          ...defined('agentAvatarUrl', agent?.avatarImageUrl),
          content: '',
          timestamp: new Date(),
        });
      },
      onJudgeDecision: (decision) => {
        // Shown in the progress bar rather than as a chat bubble.
        useGroupChatStore.getState().setJudgeDecision({
          agentId: decision.decidedAgentId,
          agentName: decision.decidedAgentName,
          reason: decision.reason,
        });
      },
      onToken: (tokenInfo) => {
        useGroupChatStore.getState().appendStreamingContentFor(tokenInfo.messageId, tokenInfo.token);
      },
      onTurnCompleted: (turn) => {
        const store = useGroupChatStore.getState();
        // Commit the turn's final content into the message (server truth
        // wins) and stop rendering the in-flight stream for it.
        store.setMessageContent(turn.roomId, turn.messageId, turn.content ?? '');
        store.setStreamingContentFor(turn.messageId, '');
      },
      onFinished: (finalMessages) => {
        useGroupChatStore.getState().updateRoomFromServer(currentRoomId, finalMessages);
        finish();
      },
      onError: (message) => {
        console.error('[GroupChat] Orchestrator error:', message);
        // Drop the empty placeholders so no ghost bubbles remain.
        useGroupChatStore.getState().removeEmptyAssistantMessages(currentRoomId);
        finish();
      },
      onClose: finish,
    });
  }, [
    input,
    currentRoomId,
    isGenerating,
    roomAgents,
    addMessage,
    setInput,
    setIsGenerating,
    clearStreamingContents,
    setCurrentSpeakingAgent,
    setCurrentRound,
    setTotalRounds,
    setTurnProgress,
    setJudgeDecision,
  ]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="mx-auto flex h-full max-w-[1600px] flex-col px-7 pb-12 pt-6">
      {/* Header */}
      <div className="mb-[22px] flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">Group Chat</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            Multi-agent group conversations. Add agents to a room and they'll coordinate and share context.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={() => setShowCreate(true)}
            disabled={agents.length === 0}
          >
            <Plus />
            New Room
          </button>
        </div>
      </div>

      {/* Room Selector / Chat Area */}
      <div className="flex min-h-0 flex-1 gap-3.5">
        {/* Room list sidebar */}
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors flex w-60 shrink-0 flex-col">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
              <Users size={14} />
              Rooms
            </div>
            <span className="text-xs text-[var(--text-2)]">{Object.keys(rooms).length}</span>
          </div>
          <div className="flex-1 overflow-auto">
            {Object.values(rooms).length === 0 && (
              <div className="p-4 text-center text-[13px] text-[var(--text-2)]">
                No group rooms yet. Create one to start a multi-agent conversation.
              </div>
            )}
            {Object.values(rooms).map((room) => (
              <div
                key={room.id}
                className={`flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors last:border-b-0 hover:bg-[var(--bg-2)]${room.id === currentRoomId ? ' bg-[var(--bg-2)]' : ''}`}
              >
                {/*
                  The row carries both "open room" and "delete room", so it is
                  not itself a button — a button may not contain another. The
                  primary action wraps the content and delete sits beside it.
                */}
                <button
                  type="button"
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                  onClick={() => setCurrentRoom(room.id)}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)] [&>svg]:h-4 [&>svg]:w-4">
                    <MessageSquare size={14} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[13px] font-semibold">{room.name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-2)]">
                      {room.agentIds.length} agent{room.agentIds.length !== 1 ? 's' : ''} &middot;{' '}
                      {room.messages.length} messages
                    </div>
                  </div>
                </button>
                <button
                  className="relative flex h-5 w-5 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                  onClick={() => deleteRoom(room.id)}
                  aria-label={`Delete room ${room.name}`}
                >
                  <Trash2 size={10} />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Chat Area */}
        {currentRoom ? (
          <div className="flex min-w-0 flex-1 flex-col gap-3.5">
            {/* Room header */}
            <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors px-3.5 py-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    {currentRoom.name}
                    <span
                      className={`inline-flex items-center gap-1 rounded-xl border px-2 py-0.5 text-[10px] font-semibold ${isJudgeJury ? 'border-[rgba(124,92,255,0.2)] bg-[rgba(124,92,255,0.12)] text-[var(--accent)]' : 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]'}`}
                    >
                      {isJudgeJury ? <Gavel size={10} /> : <Scale size={10} />}
                      {GROUP_CHAT_MODE_LABELS[roomConfig?.mode ?? 'round-robin']}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--text-2)]">
                    {currentRoom.description || 'No description'} &middot; {currentRoom.messages.length} messages
                    {isJudgeJury && roomConfig && (
                      <>
                        {' '}
                        &middot; {roomConfig.maxRounds} review cycle{roomConfig.maxRounds !== 1 ? 's' : ''} &middot; max{' '}
                        {roomConfig.maxTurns} messages
                      </>
                    )}
                  </div>
                </div>
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                  onClick={() => setShowSettings(!showSettings)}
                >
                  <Settings size={12} />
                  Settings
                </button>
              </div>

              {/* Judge & Jury: the judge presides over the bench */}
              {isJudgeJury && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] uppercase tracking-[0.4px] text-[var(--text-3)]">Judge</span>
                  {judgeAgent ? (
                    <div
                      className="inline-flex items-center gap-1 rounded-xl border border-[rgba(124,92,255,0.2)] bg-[rgba(124,92,255,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]"
                      title={`${judgeAgent.name} — ${judgeAgent.role}`}
                    >
                      <AgentAvatar agent={judgeAgent} size={14} />
                      <span>{judgeAgent.name}</span>
                      <button
                        className="relative flex h-3.5 w-3.5 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                        title="Remove Judge"
                        onClick={() => removeAgentFromCurrentRoom(judgeAgent.id)}
                      >
                        <X size={8} />
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-[var(--text-3)]">none selected — room runs as round-robin</span>
                  )}
                  <span className="ml-1 text-[10px] uppercase tracking-[0.4px] text-[var(--text-3)]">Jury</span>
                  {juryAgents.map((agent) => (
                    <div
                      key={agent.id}
                      className="inline-flex items-center gap-1 rounded-xl border border-[rgba(124,92,255,0.2)] bg-[rgba(124,92,255,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]"
                      title={`${agent.name} - ${agent.role}`}
                    >
                      <AgentAvatar agent={agent} size={14} />
                      <span>{agent.name}</span>
                      <button
                        className="relative flex h-3.5 w-3.5 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                        onClick={() => removeAgentFromCurrentRoom(agent.id)}
                        aria-label={`Remove ${agent.name} from the jury`}
                      >
                        <X size={8} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Agent chips */}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {(isJudgeJury ? juryPool : roomAgents).map((agent) => (
                  <div
                    key={agent.id}
                    className="inline-flex items-center gap-1 rounded-xl border border-[rgba(124,92,255,0.2)] bg-[rgba(124,92,255,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)] cursor-pointer"
                    title={`${agent.name} - ${agent.role}`}
                  >
                    <AgentAvatar agent={agent} size={14} />
                    <span>{agent.name}</span>
                    <button
                      className="relative flex h-3.5 w-3.5 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                      onClick={() => removeAgentFromCurrentRoom(agent.id)}
                      aria-label={`Remove ${agent.name} from the room`}
                    >
                      <X size={8} />
                    </button>
                  </div>
                ))}
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                  onClick={() => setShowAgentSelector(true)}
                >
                  <Plus size={10} />
                  Add Agent
                </button>
              </div>
            </div>

            {/* Orchestration Progress Bar */}
            {isGenerating && currentSpeakingAgentId && (
              <div
                className={`rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors flex items-center gap-2.5 border-l-[3px] px-3.5 py-1.5`}
                style={{
                  borderLeftColor: roomAgents.find((a) => a.id === currentSpeakingAgentId)
                    ? (() => {
                        const a = roomAgents.find((ra) => ra.id === currentSpeakingAgentId);
                        return a ? a.colorB : 'var(--accent)';
                      })()
                    : 'var(--accent)',
                }}
              >
                <Bot size={14} className="shrink-0 text-[var(--accent)]" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-1)]">
                    <span
                      className="inline-block h-2 w-2 animate-[pulse_1.2s_ease-in-out_infinite] rounded-full"
                      style={{
                        background: (() => {
                          const a = roomAgents.find((ra) => ra.id === currentSpeakingAgentId);
                          return a ? `linear-gradient(135deg, ${a.colorA}, ${a.colorB})` : 'var(--accent)';
                        })(),
                      }}
                    />
                    {currentSpeakingAgentId === roomConfig?.judgeAgentId
                      ? 'Judge is speaking...'
                      : `${roomAgents.find((a) => a.id === currentSpeakingAgentId)?.name || 'Agent'} is speaking...`}
                  </div>
                  {(turnProgress || lastJudgeDecision?.reason) && (
                    <div className="mt-px text-[11px] text-[var(--text-3)]">
                      {turnProgress}
                      {lastJudgeDecision?.reason && isJudgeJury && (
                        <span className="text-[var(--accent-2)]">
                          {turnProgress ? ' • ' : ''}
                          {lastJudgeDecision.reason}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Messages */}
            <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors flex flex-1 flex-col overflow-hidden">
              <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
                {currentRoom.messages.length === 0 && (
                  <div className="p-8 text-center text-[var(--text-2)]">
                    <p className="mb-1 text-[15px] font-semibold">Start a group conversation</p>
                    <p className="text-[13px]">
                      {isJudgeJury
                        ? 'Send a task — the Judge plans the work, calls the right juror for each step, and stops when it is done.'
                        : 'Send a message and all agents in the room will respond.'}
                    </p>
                  </div>
                )}

                {currentRoom.messages.map((message) => (
                  <div
                    key={message.id}
                    className="flex items-start gap-2.5"
                    style={{ flexDirection: message.role === 'user' ? 'row-reverse' : 'row' }}
                  >
                    {/* Avatar */}
                    <div
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-[var(--text-0)]"
                      style={{
                        background: message.agentColor
                          ? message.agentColor
                          : message.role === 'user'
                            ? 'var(--accent)'
                            : 'var(--bg-3)',
                      }}
                    >
                      {message.role === 'user' ? 'U' : message.agentName?.[0] || 'A'}
                    </div>

                    {/* Message */}
                    <div className="min-w-0 max-w-[80%]">
                      {message.agentName && (
                        <div className="mb-0.5 ml-0.5 text-[11px] font-semibold text-[var(--accent-2)]">
                          {message.agentName}
                        </div>
                      )}
                      <div
                        className="relative rounded-[10px] px-3.5 py-2.5 text-[13.5px] leading-[1.5]"
                        style={{
                          background: message.role === 'user' ? 'var(--accent)' : 'var(--bg-3)',
                          color: 'var(--text-1)',
                        }}
                      >
                        <div className="whitespace-pre-wrap break-words">
                          {message.content ||
                            (message.role === 'assistant' && isGenerating
                              ? streamingContents[message.id] || '...'
                              : '')}
                        </div>
                      </div>
                      <div className="mt-0.5 flex h-[18px] items-center gap-1 px-1 text-[10px] text-[var(--text-3)]">
                        <span>{formatTime(message.timestamp)}</span>
                      </div>
                    </div>
                  </div>
                ))}

                <div ref={messagesEndRef} />
              </div>
            </div>

            {/* Input */}
            <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-3.5">
              <div className="flex gap-2">
                <Textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={
                    isJudgeJury
                      ? 'Send a task — the Judge will decide who speaks...'
                      : 'Send a message to all agents...'
                  }
                  className="flex-1"
                  rows={1}
                  disabled={isGenerating}
                />
                <button
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] h-10"
                  onClick={handleSend}
                  disabled={!input.trim() || isGenerating}
                  aria-label={isGenerating ? 'Stop generating' : 'Send message'}
                >
                  {isGenerating ? <Square size={16} /> : <Send size={16} />}
                </button>
              </div>
              <div className="mt-1.5 text-[11px] text-[var(--text-3)]">
                Message will be sent to all {roomAgents.length} agent{roomAgents.length !== 1 ? 's' : ''} in the room
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center">
            <div className="p-8 text-center text-[var(--text-2)]">
              <Users size={48} className="mx-auto mb-4 opacity-30" />
              <p className="mb-1 text-[15px] font-semibold">Select a room or create one</p>
              <p className="text-[13px]">Group chats let multiple agents collaborate on tasks together.</p>
              <button
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] mt-4"
                onClick={() => setShowCreate(true)}
              >
                <Plus />
                Create Room
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Create Room Dialog */}
      {showCreate && (
        <CreateRoomDialog agents={agents} onCreate={handleCreateRoom} onClose={() => setShowCreate(false)} />
      )}

      {/* Room Settings Dialog */}
      {showSettings && currentRoom && (
        <RoomSettingsDialog room={currentRoom} agents={agents} onClose={() => setShowSettings(false)} />
      )}

      {/* Add Agent to Room Dialog */}
      {showAgentSelector && currentRoom && (
        <Dialog.Root
          open
          onOpenChange={(next) => {
            if (!next) setShowAgentSelector(false);
          }}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
            <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[360px] -translate-x-1/2 -translate-y-1/2 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
              <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
                <Dialog.Title className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
                  Add Agent to Room
                </Dialog.Title>
                <Dialog.Description className="sr-only">
                  Pick an agent to add to this room&apos;s roster.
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
              <div className="max-h-80 overflow-auto p-4">
                <AgentPicker
                  agents={availableAgents}
                  selectedIds={[]}
                  onToggle={addAgentToCurrentRoom}
                  maxHeight={300}
                  emptyMessage="All agents are already in this room."
                />
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </div>
  );
}
