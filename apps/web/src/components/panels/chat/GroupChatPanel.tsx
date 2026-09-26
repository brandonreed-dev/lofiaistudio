import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useGroupChatStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { openGroupChatStream } from '@/lib/services/groupChatService';
import { Plus, Trash2, Settings, MessageSquare, Users, Send, Square, Bot, X, Gavel, Scale } from 'lucide-react';
import type { GroupChatMessage } from '@lofiaistudio/shared';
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
import { CreateRoomDialog } from './parts/groupChat/CreateRoomDialog';
import { RoomSettingsDialog } from './parts/groupChat/RoomSettingsDialog';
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

  const { agents, loadCollection } = useOrchestrationStore();
  const [input, setInput] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [showAgentSelector, setShowAgentSelector] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  // Dispose handle for the in-flight group orchestration stream; closed on
  // unmount so late tokens never hit dead state.
  const groupStreamRef = useRef<(() => void) | null>(null);
  useEffect(() => () => {
    groupStreamRef.current?.();
    groupStreamRef.current = null;
  }, []);

  useEffect(() => {
    void loadCollection('agents');
  }, [loadCollection]);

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
    return agents.filter(a => currentRoom.agentIds.includes(a.id));
  }, [currentRoom, agents]);

  const roomConfig = useMemo(
    () => (currentRoom ? resolveRoomConfig(currentRoom) : null),
    [currentRoom]
  );
  const isJudgeJury = roomConfig?.mode === 'judge-jury';
  const judgeAgent = useMemo(
    () => (roomConfig?.judgeAgentId ? agents.find(a => a.id === roomConfig.judgeAgentId) ?? null : null),
    [agents, roomConfig]
  );
  const juryAgents = useMemo(
    () => (roomConfig ? roomAgents.filter(a => roomConfig.juryAgentIds.includes(a.id)) : []),
    [roomAgents, roomConfig]
  );
  // The Judge presides over the bench; it is not one of its own jurors.
  const juryPool = useMemo(
    () => (judgeAgent ? roomAgents.filter(a => a.id !== judgeAgent.id) : roomAgents),
    [roomAgents, judgeAgent]
  );

  const availableAgents = agents.filter(
    a => !currentRoom || !currentRoom.agentIds.includes(a.id)
  );

  const handleCreateRoom = useCallback((draft: RoomDraft) => {
    createRoom(draft.name.trim(), draft.description.trim(), rosterForDraft(draft), configForDraft(draft));
    setShowCreate(false);
  }, [createRoom]);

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

    const agentInfo = roomAgents.map(a => ({
      id: a.id,
      name: a.name,
      role: a.role,
      model: a.model,
      systemPrompt: a.systemPrompt,
      colorA: a.colorA,
      colorB: a.colorB,
      avatar: a.avatar,
      avatarImageUrl: a.avatarImageUrl,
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

    groupStreamRef.current = openGroupChatStream(
      request,
      {
        onTurnStarted: (turn) => {
          const store = useGroupChatStore.getState();
          const decision = store.lastJudgeDecision;
          store.setCurrentSpeakingAgent(turn.agentId);
          store.setCurrentRound(turn.round);
          store.setTotalRounds(turn.totalRounds);
          store.setTurnProgress(buildTurnProgressText({
            mode: config.mode,
            round: turn.round,
            totalRounds: turn.totalRounds,
            turnIndex: turn.turnIndex,
            totalAgents: turn.totalAgents,
            maxTurns: config.mode === 'judge-jury' ? config.maxTurns : undefined,
            decidedAgentName: decision?.agentName ?? undefined,
            decisionReason: decision?.reason,
          }));
          // The placeholder reuses the server-minted message id so tokens
          // attach to exactly this message — otherwise every empty
          // placeholder of the same agent renders the same in-flight text.
          const agent = roomAgents.find(a => a.id === turn.agentId);
          store.addMessage(turn.roomId, {
            id: turn.messageId,
            roomId: turn.roomId,
            role: 'assistant',
            agentId: turn.agentId,
            agentName: turn.agentName,
            agentColor: agent ? `linear-gradient(135deg, ${agent.colorA}, ${agent.colorB})` : undefined,
            agentAvatarUrl: agent?.avatarImageUrl,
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
      }
    );
  }, [input, currentRoomId, isGenerating, roomAgents, addMessage, setInput, setIsGenerating, clearStreamingContents, setCurrentSpeakingAgent, setCurrentRound, setTotalRounds, setTurnProgress, setJudgeDecision]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="orch-view" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Header */}
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">Group Chat</h1>
          <p className="orch-view-subtitle">
            Multi-agent group conversations. Add agents to a room and they'll coordinate and share context.
          </p>
        </div>
        <div className="orch-view-actions">
          <button className="orch-btn primary" onClick={() => setShowCreate(true)} disabled={agents.length === 0}>
            <Plus />New Room
          </button>
        </div>
      </div>

      {/* Room Selector / Chat Area */}
      <div style={{ display: 'flex', gap: 14, flex: 1, minHeight: 0 }}>
        {/* Room list sidebar */}
        <div className="orch-card" style={{ width: 240, flexShrink: 0, display: 'flex', flexDirection: 'column' }}>
          <div className="orch-card-header">
            <div className="orch-card-title">
              <Users size={14} />Rooms
            </div>
            <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{Object.keys(rooms).length}</span>
          </div>
          <div style={{ flex: 1, overflow: 'auto' }}>
            {Object.values(rooms).length === 0 && (
              <div style={{ padding: 16, textAlign: 'center', color: 'var(--text-2)', fontSize: 13 }}>
                No group rooms yet. Create one to start a multi-agent conversation.
              </div>
            )}
            {Object.values(rooms).map(room => (
              <div
                key={room.id}
                className={`orch-row${room.id === currentRoomId ? ' active' : ''}`}
                style={{ cursor: 'pointer' }}
                onClick={() => setCurrentRoom(room.id)}
              >
                <div className="orch-row-icon">
                  <MessageSquare size={14} />
                </div>
                <div className="orch-row-main">
                  <div className="orch-row-title" style={{ fontSize: 13 }}>{room.name}</div>
                  <div className="orch-row-sub" style={{ fontSize: 11 }}>
                    {room.agentIds.length} agent{room.agentIds.length !== 1 ? 's' : ''} &middot; {room.messages.length} messages
                  </div>
                </div>
                <button
                  className="orch-icon-btn"
                  style={{ width: 20, height: 20 }}
                  onClick={(e) => { e.stopPropagation(); deleteRoom(room.id); }}
                >
                  <Trash2 size={10} />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Chat Area */}
        {currentRoom ? (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
            {/* Room header */}
            <div className="orch-card" style={{ padding: '10px 14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
                    {currentRoom.name}
                    <span className={`orch-chip ${isJudgeJury ? 'purple' : ''}`} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10 }}>
                      {isJudgeJury ? <Gavel size={10} /> : <Scale size={10} />}
                      {GROUP_CHAT_MODE_LABELS[roomConfig?.mode ?? 'round-robin']}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-2)', marginTop: 2 }}>
                    {currentRoom.description || 'No description'} &middot; {currentRoom.messages.length} messages
                    {isJudgeJury && roomConfig && (
                      <> &middot; {roomConfig.maxRounds} review cycle{roomConfig.maxRounds !== 1 ? 's' : ''} &middot; max {roomConfig.maxTurns} messages</>
                    )}
                  </div>
                </div>
                <button className="orch-btn xs ghost" onClick={() => setShowSettings(!showSettings)}>
                  <Settings size={12} />Settings
                </button>
              </div>

              {/* Judge & Jury: the judge presides over the bench */}
              {isJudgeJury && (
                <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.4, color: 'var(--text-3)' }}>Judge</span>
                  {judgeAgent ? (
                    <div className="orch-chip purple" style={{ display: 'flex', alignItems: 'center', gap: 4 }} title={`${judgeAgent.name} — ${judgeAgent.role}`}>
                      <AgentAvatar agent={judgeAgent} size={14} />
                      <span>{judgeAgent.name}</span>
                      <button
                        className="orch-icon-btn"
                        style={{ width: 14, height: 14 }}
                        title="Remove Judge"
                        onClick={() => removeAgentFromCurrentRoom(judgeAgent.id)}
                      >
                        <X size={8} />
                      </button>
                    </div>
                  ) : (
                    <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
                      none selected — room runs as round-robin
                    </span>
                  )}
                  <span style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.4, color: 'var(--text-3)', marginLeft: 4 }}>Jury</span>
                  {juryAgents.map(agent => (
                    <div
                      key={agent.id}
                      className="orch-chip purple"
                      style={{ display: 'flex', alignItems: 'center', gap: 4 }}
                      title={`${agent.name} - ${agent.role}`}
                    >
                      <AgentAvatar agent={agent} size={14} />
                      <span>{agent.name}</span>
                      <button
                        className="orch-icon-btn"
                        style={{ width: 14, height: 14 }}
                        onClick={() => removeAgentFromCurrentRoom(agent.id)}
                      >
                        <X size={8} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Agent chips */}
              <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {(isJudgeJury ? juryPool : roomAgents).map(agent => (
                  <div
                    key={agent.id}
                    className="orch-chip purple"
                    style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}
                    title={`${agent.name} - ${agent.role}`}
                  >
                    <AgentAvatar agent={agent} size={14} />
                    <span>{agent.name}</span>
                    <button
                      className="orch-icon-btn"
                      style={{ width: 14, height: 14 }}
                      onClick={() => removeAgentFromCurrentRoom(agent.id)}
                    >
                      <X size={8} />
                    </button>
                  </div>
                ))}
                <button className="orch-btn xs ghost" onClick={() => setShowAgentSelector(true)}>
                  <Plus size={10} />Add Agent
                </button>
              </div>
            </div>

            {/* Orchestration Progress Bar */}
            {isGenerating && currentSpeakingAgentId && (
              <div className="orch-card" style={{
                padding: '6px 14px',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                borderLeft: roomAgents.find(a => a.id === currentSpeakingAgentId) ? 
                  `3px solid ${(() => {
                    const a = roomAgents.find(ra => ra.id === currentSpeakingAgentId);
                    return a ? a.colorB : 'var(--accent)';
                  })()}` : '3px solid var(--accent)',
              }}>
                <Bot size={14} style={{ flexShrink: 0, color: 'var(--accent)' }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{
                    fontSize: 12, fontWeight: 600, color: 'var(--text-1)',
                    display: 'flex', alignItems: 'center', gap: 6,
                  }}>
                    <span style={{
                      display: 'inline-block',
                      width: 8, height: 8,
                      borderRadius: '50%',
                      background: (() => {
                        const a = roomAgents.find(ra => ra.id === currentSpeakingAgentId);
                        return a ? `linear-gradient(135deg, ${a.colorA}, ${a.colorB})` : 'var(--accent)';
                      })(),
                      animation: 'pulse 1.2s ease-in-out infinite',
                    }} />
                    {currentSpeakingAgentId === roomConfig?.judgeAgentId
                      ? 'Judge is speaking...'
                      : `${roomAgents.find(a => a.id === currentSpeakingAgentId)?.name || 'Agent'} is speaking...`}
                  </div>
                  {(turnProgress || lastJudgeDecision?.reason) && (
                    <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 1 }}>
                      {turnProgress}
                      {lastJudgeDecision?.reason && isJudgeJury && (
                        <span style={{ color: 'var(--accent-2)' }}>{turnProgress ? ' • ' : ''}{lastJudgeDecision.reason}</span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Messages */}
            <div className="orch-card" style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
                {currentRoom.messages.length === 0 && (
                  <div style={{ textAlign: 'center', color: 'var(--text-2)', padding: 32 }}>
                    <p style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Start a group conversation</p>
                    <p style={{ fontSize: 13 }}>
                      {isJudgeJury
                        ? 'Send a task — the Judge plans the work, calls the right juror for each step, and stops when it is done.'
                        : 'Send a message and all agents in the room will respond.'}
                    </p>
                  </div>
                )}

                {currentRoom.messages.map((message) => (
                  <div
                    key={message.id}
                    style={{
                      display: 'flex',
                      gap: 10,
                      flexDirection: message.role === 'user' ? 'row-reverse' : 'row',
                      alignItems: 'flex-start',
                    }}
                  >
                    {/* Avatar */}
                    <div
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: '50%',
                        background: message.agentColor
                          ? message.agentColor
                          : message.role === 'user' ? 'var(--accent)' : 'var(--bg-3)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 10,
                        fontWeight: 700,
                        color: 'var(--text-0)',
                        flexShrink: 0,
                      }}
                    >
                      {message.role === 'user' ? 'U' : (message.agentName?.[0] || 'A')}
                    </div>

                    {/* Message */}
                    <div style={{ maxWidth: '80%', minWidth: 0 }}>
                      {message.agentName && (
                        <div style={{
                          fontSize: 11, fontWeight: 600,
                          color: 'var(--accent-2)', marginBottom: 2, marginLeft: 2,
                        }}>
                          {message.agentName}
                        </div>
                      )}
                      <div
                        style={{
                          borderRadius: 10,
                          padding: '10px 14px',
                          background: message.role === 'user' ? 'var(--accent)' : 'var(--bg-3)',
                          color: 'var(--text-1)',
                          position: 'relative',
                          lineHeight: 1.5,
                          fontSize: 13.5,
                        }}
                      >
                        <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                          {message.content || (message.role === 'assistant' && isGenerating ? (streamingContents[message.id] || '...') : '')}
                        </div>
                      </div>
                      <div style={{
                        display: 'flex', alignItems: 'center', gap: 4,
                        marginTop: 2, fontSize: 10, color: 'var(--text-3)',
                        padding: '0 4px', height: 18,
                      }}>
                        <span>{formatTime(message.timestamp)}</span>
                      </div>
                    </div>
                  </div>
                ))}

                <div ref={messagesEndRef} />
              </div>
            </div>

            {/* Input */}
            <div className="orch-card" style={{ padding: 14 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={isJudgeJury
                    ? 'Send a task — the Judge will decide who speaks...'
                    : 'Send a message to all agents...'}
                  style={{
                    flex: 1,
                    resize: 'none',
                    borderRadius: 8,
                    border: '1px solid var(--border-c)',
                    background: 'var(--bg-2)',
                    padding: '8px 12px',
                    fontSize: 13.5,
                    color: 'var(--text-1)',
                    outline: 'none',
                    minHeight: 40,
                    lineHeight: 1.5,
                  }}
                  rows={1}
                  disabled={isGenerating}
                />
                <button
                  className="orch-btn primary"
                  style={{ height: 40 }}
                  onClick={handleSend}
                  disabled={!input.trim() || isGenerating}
                >
                  {isGenerating ? <Square size={16} /> : <Send size={16} />}
                </button>
              </div>
              <div style={{ marginTop: 6, fontSize: 11, color: 'var(--text-3)' }}>
                Message will be sent to all {roomAgents.length} agent{roomAgents.length !== 1 ? 's' : ''} in the room
              </div>
            </div>
          </div>
        ) : (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ textAlign: 'center', color: 'var(--text-2)', padding: 32 }}>
              <Users size={48} style={{ opacity: 0.3, margin: '0 auto 16px' }} />
              <p style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Select a room or create one</p>
              <p style={{ fontSize: 13 }}>
                Group chats let multiple agents collaborate on tasks together.
              </p>
              <button className="orch-btn primary" style={{ marginTop: 16 }} onClick={() => setShowCreate(true)}>
                <Plus />Create Room
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Create Room Dialog */}
      {showCreate && (
        <CreateRoomDialog
          agents={agents}
          onCreate={handleCreateRoom}
          onClose={() => setShowCreate(false)}
        />
      )}

      {/* Room Settings Dialog */}
      {showSettings && currentRoom && (
        <RoomSettingsDialog
          room={currentRoom}
          agents={agents}
          onClose={() => setShowSettings(false)}
        />
      )}

      {/* Add Agent to Room Dialog */}
      {showAgentSelector && currentRoom && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(0,0,0,0.5)',
        }}>
          <div className="orch-card" style={{ width: 360 }}>
            <div className="orch-card-header">
              <div className="orch-card-title">Add Agent to Room</div>
              <button className="orch-icon-btn" onClick={() => setShowAgentSelector(false)}><X size={16} /></button>
            </div>
            <div className="orch-card-body" style={{ maxHeight: 320, overflow: 'auto' }}>
              <AgentPicker
                agents={availableAgents}
                selectedIds={[]}
                onToggle={addAgentToCurrentRoom}
                maxHeight={300}
                emptyMessage="All agents are already in this room."
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}