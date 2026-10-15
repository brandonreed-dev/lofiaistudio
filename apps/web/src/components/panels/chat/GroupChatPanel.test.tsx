import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import type { Agent, GroupChatMessage, GroupChatRoom } from '@lofiaistudio/shared';
import { GroupChatPanel } from './GroupChatPanel';
import * as groupChatService from '@/lib/services/groupChatService';
import type { GroupChatStreamCallbacks } from '@/lib/services/groupChatService';
import { axeViolations, describeViolations } from '@/test/axe';

/**
 * The panel uses `useGroupChatStore` both as a hook (no selector) and via
 * `getState()`, so the mock has to be callable *and* carry `getState`.
 */
const gcs = vi.hoisted(() => {
  const state = {
    rooms: {} as Record<string, unknown>,
    currentRoomId: null as string | null,
    createRoom: vi.fn(),
    deleteRoom: vi.fn(),
    setCurrentRoom: vi.fn(),
    addAgentToRoom: vi.fn(),
    removeAgentFromRoom: vi.fn(),
    addMessage: vi.fn(),
    isGenerating: false,
    setIsGenerating: vi.fn(),
    streamingContents: {} as Record<string, string>,
    clearStreamingContents: vi.fn(),
    setCurrentSpeakingAgent: vi.fn(),
    setCurrentRound: vi.fn(),
    setTotalRounds: vi.fn(),
    setTurnProgress: vi.fn(),
    setJudgeDecision: vi.fn(),
    lastJudgeDecision: null as { agentId: string | null; agentName: string | null; reason: string } | null,
    hydrateRooms: vi.fn(),
    currentSpeakingAgentId: null as string | null,
    turnProgress: '',
    conversationRounds: 1,
    appendStreamingContentFor: vi.fn(),
    setMessageContent: vi.fn(),
    setStreamingContentFor: vi.fn(),
    updateRoomFromServer: vi.fn(),
    removeEmptyAssistantMessages: vi.fn(),
  };
  // The panel calls this with no selector, but the dialogs it renders (e.g.
  // RoomSettingsDialog) pass one — so the mock has to support both shapes.
  const hook = Object.assign((selector?: (state: typeof state) => unknown) => (selector ? selector(state) : state), {
    getState: () => state,
  });
  return { state, hook, agents: [] as Agent[] };
});

vi.mock('@/stores', () => ({ useGroupChatStore: gcs.hook }));
vi.mock('@/lib/queries/collections', () => ({
  useCollection: (name: string) => ({ data: name === 'agents' ? gcs.agents : [] }),
}));
vi.mock('@/lib/services/groupChatService', () => ({
  openGroupChatStream: vi.fn(() => vi.fn()),
}));

const openGroupChatStream = vi.mocked(groupChatService.openGroupChatStream);

/** The callbacks handed to the n-th `openGroupChatStream` call. */
function stream(index = 0): GroupChatStreamCallbacks {
  const call = openGroupChatStream.mock.calls[index];
  if (!call) throw new Error(`No stream was opened at index ${index}`);
  return call[1];
}

function agent(overrides: Partial<Agent> = {}): Agent {
  return {
    id: 'a1',
    name: 'Alpha',
    role: 'writer',
    model: 'gemma3',
    systemPrompt: '',
    status: 'idle',
    project: '',
    avatar: 'A',
    colorA: '#111111',
    colorB: '#222222',
    skillIds: [],
    workflowIds: [],
    runCount: 0,
    capabilities: {
      skillRead: true,
      skillCreate: false,
      skillUpdate: false,
      skillDelete: false,
      projectRead: true,
      projectWrite: false,
    },
    ...overrides,
  };
}

function message(overrides: Partial<GroupChatMessage> = {}): GroupChatMessage {
  return {
    id: 'm1',
    roomId: 'r1',
    role: 'assistant',
    content: 'hello',
    timestamp: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function room(overrides: Partial<GroupChatRoom> = {}): GroupChatRoom {
  return {
    id: 'r1',
    name: 'Debate',
    description: '',
    agentIds: ['a1'],
    messages: [],
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    systemPrompt: '',
    ...overrides,
  };
}

const AGENTS = [
  agent(),
  agent({ id: 'a2', name: 'Beta', role: 'reviewer', avatar: 'B' }),
  agent({ id: 'a3', name: 'Gamma', role: 'planner', avatar: 'G' }),
];

function turn(overrides: Partial<Parameters<GroupChatStreamCallbacks['onTurnStarted']>[0]> = {}) {
  return {
    roomId: 'r1',
    agentId: 'a1',
    agentName: 'Alpha',
    round: 1,
    totalRounds: 1,
    turnIndex: 0,
    totalAgents: 1,
    status: 'started' as const,
    messageId: 'srv-1',
    ...overrides,
  };
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

/** Resets every `vi.fn()` held on the mocked store. */
function resetStoreMocks() {
  for (const value of Object.values(gcs.state)) {
    if (typeof value === 'function') {
      (value as unknown as { mockReset?: () => void }).mockReset?.();
    }
  }
}

/** The clickable row for a room in the sidebar. */
/** The room's primary action — the button that selects the room. */
function openButtonFor(name: string): HTMLButtonElement {
  const button = screen.getByText(name).closest('button');
  if (!button) throw new Error(`No open button found for "${name}"`);
  return button;
}

/** The room row container, which holds the open control and the delete control. */
function roomRow(name: string): HTMLElement {
  const row = openButtonFor(name).parentElement;
  if (!row) throw new Error(`No room row found for "${name}"`);
  return row;
}

/** The sidebar delete control for a room. */
function deleteButtonFor(name: string): HTMLButtonElement {
  const button = roomRow(name).querySelector<HTMLButtonElement>('[aria-label^="Delete room"]');
  if (!button) throw new Error(`No delete button for "${name}"`);
  return button;
}

function composer(): HTMLTextAreaElement {
  return screen.getByRole('textbox') as HTMLTextAreaElement;
}

/**
 * The send control sits next to the composer. Queried structurally because the
 * icon-only button has no accessible name yet (flagged for the a11y pass).
 */
function sendButton(): HTMLButtonElement {
  const button = composer().nextElementSibling;
  if (!button) throw new Error('No send button found');
  return button as HTMLButtonElement;
}

/** Fills the composer and sends, so a stream is open on the mocked service. */
function send(text = 'go') {
  fireEvent.change(composer(), { target: { value: text } });
  fireEvent.click(sendButton());
}

describe('GroupChatPanel', () => {
  beforeEach(() => {
    gcs.agents = AGENTS;
    gcs.state.rooms = {};
    gcs.state.currentRoomId = null;
    gcs.state.isGenerating = false;
    gcs.state.streamingContents = {};
    gcs.state.lastJudgeDecision = null;
    gcs.state.currentSpeakingAgentId = null;
    gcs.state.turnProgress = '';
    gcs.state.conversationRounds = 1;
    resetStoreMocks();
    openGroupChatStream.mockReset();
    openGroupChatStream.mockReturnValue(vi.fn());
    vi.stubGlobal('crypto', { randomUUID: () => 'user-1' });
  });

  it('renders the room action and the group-chat hint', () => {
    render(<GroupChatPanel />);

    // The panel header owns the page title now, so the group view shows the
    // room action plus its own hint line instead of a second <h1>.
    expect(screen.getByRole('button', { name: /New Room/ })).toBeTruthy();
    expect(screen.getByText(/Multi-agent group conversations/)).toBeTruthy();
  });

  it('hydrates the persisted rooms on mount', () => {
    render(<GroupChatPanel />);

    expect(gcs.state.hydrateRooms).toHaveBeenCalledTimes(1);
  });

  it('disables New Room when there are no agents to put in one', () => {
    gcs.agents = [];
    render(<GroupChatPanel />);

    expect((screen.getByRole('button', { name: 'New Room' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows the empty rooms state', () => {
    render(<GroupChatPanel />);

    expect(screen.getByText('No group rooms yet. Create one to start a multi-agent conversation.')).toBeTruthy();
  });

  it('lists the rooms with their agent and message counts', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1', 'a2'], messages: [message()] }) };
    render(<GroupChatPanel />);

    expect(screen.getByText('Debate')).toBeTruthy();
    expect(screen.getByText(/2 agents/)).toBeTruthy();
    expect(screen.getByText(/1 messages/)).toBeTruthy();
  });

  it('uses the singular for a one-agent room', () => {
    gcs.state.rooms = { r1: room() };
    render(<GroupChatPanel />);

    expect(screen.getByText(/1 agent/)).toBeTruthy();
    expect(screen.getByText(/0 messages/)).toBeTruthy();
  });

  it('selects a room when its open control is clicked', () => {
    gcs.state.rooms = { r1: room() };
    render(<GroupChatPanel />);

    // Clear first so the assertion can only be satisfied by the click itself.
    gcs.state.setCurrentRoom.mockClear();
    fireEvent.click(openButtonFor('Debate'));

    expect(gcs.state.setCurrentRoom).toHaveBeenCalledWith('r1');
  });

  it('deletes a room without selecting it', () => {
    gcs.state.rooms = { r1: room() };
    render(<GroupChatPanel />);

    fireEvent.click(deleteButtonFor('Debate'));

    expect(gcs.state.deleteRoom).toHaveBeenCalledWith('r1');
    expect(gcs.state.setCurrentRoom).not.toHaveBeenCalled();
  });

  it('prompts for a room when none is selected', () => {
    gcs.state.rooms = { r1: room() };
    render(<GroupChatPanel />);

    expect(screen.getByText('Select a room or create one')).toBeTruthy();
    expect(screen.getByText('Group chats let multiple agents collaborate on tasks together.')).toBeTruthy();
  });

  it('opens the create dialog from the header and the placeholder', () => {
    gcs.state.rooms = { r1: room() };
    render(<GroupChatPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Create Room' }));
    expect(screen.getByRole('dialog', { name: 'Create Group Room' })).toBeTruthy();
  });

  it('creates a room from the dialog and closes it', () => {
    render(<GroupChatPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'New Room' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Create Group Room' }));
    fireEvent.change(dialog.getByLabelText('Room name'), { target: { value: '  Sprint  ' } });
    fireEvent.change(dialog.getByLabelText('Room description'), { target: { value: '  planning  ' } });
    fireEvent.click(dialog.getByText('Alpha'));
    fireEvent.click(dialog.getByText('Beta'));
    fireEvent.click(dialog.getByRole('button', { name: 'Create Room' }));

    expect(gcs.state.createRoom).toHaveBeenCalledWith('Sprint', 'planning', ['a1', 'a2'], { mode: 'round-robin' });
    expect(screen.queryByRole('dialog', { name: 'Create Group Room' })).toBeNull();
  });

  it('shows the room header with its mode badge and counts', () => {
    gcs.state.rooms = { r1: room({ description: 'weekly sync', messages: [message()] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    expect(screen.getByText('Round Robin')).toBeTruthy();
    expect(screen.getByText(/weekly sync/)).toBeTruthy();
    // Both the sidebar row and the room header report the message count.
    expect(screen.getAllByText(/1 messages/)).toHaveLength(2);
  });

  it('falls back when a room has no description', () => {
    gcs.state.rooms = { r1: room() };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    expect(screen.getByText(/No description/)).toBeTruthy();
  });

  it('shows the bench and the budgets for a judge-jury room', () => {
    gcs.state.rooms = {
      r1: room({
        mode: 'judge-jury',
        agentIds: ['a1', 'a2', 'a3'],
        judgeAgentId: 'a1',
        juryAgentIds: ['a2'],
        maxRounds: 2,
        maxTurns: 6,
      }),
    };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    expect(screen.getByText('Judge & Jury')).toBeTruthy();
    expect(screen.getByText('Judge')).toBeTruthy();
    expect(screen.getByText('Jury')).toBeTruthy();
    expect(screen.getByText(/2 review cycles/)).toBeTruthy();
    expect(screen.getByText(/max 6 messages/)).toBeTruthy();
  });

  it('says a judge-jury room with no judge runs as round-robin', () => {
    gcs.state.rooms = { r1: room({ mode: 'judge-jury', agentIds: ['a1', 'a2'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    expect(screen.getByText('none selected — room runs as round-robin')).toBeTruthy();
  });

  it('removes the judge from the room', () => {
    gcs.state.rooms = {
      r1: room({ mode: 'judge-jury', agentIds: ['a1', 'a2'], judgeAgentId: 'a1', juryAgentIds: ['a2'] }),
    };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Remove Judge' }));

    expect(gcs.state.removeAgentFromRoom).toHaveBeenCalledWith('r1', 'a1');
  });

  it('removes an agent from a roster chip', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    const chip = screen.getByText('Alpha').parentElement;
    fireEvent.click(chip!.querySelector('button')!);

    expect(gcs.state.removeAgentFromRoom).toHaveBeenCalledWith('r1', 'a1');
  });

  it('keeps the judge out of its own jury pool', () => {
    gcs.state.rooms = {
      r1: room({ mode: 'judge-jury', agentIds: ['a1', 'a2', 'a3'], judgeAgentId: 'a1', juryAgentIds: ['a2'] }),
    };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    // Alpha is the judge chip only; Beta is a juror chip *and* a pool chip.
    expect(screen.getAllByText('Alpha')).toHaveLength(1);
    expect(screen.getAllByText('Beta')).toHaveLength(2);
    expect(screen.getAllByText('Gamma')).toHaveLength(1);
  });

  it('offers only the agents that are not already in the room', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Add Agent' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Add Agent to Room' }));

    expect(dialog.getByText('Beta')).toBeTruthy();
    expect(dialog.getByText('Gamma')).toBeTruthy();
    expect(dialog.queryByText('Alpha')).toBeNull();
  });

  it('adds the picked agent and closes the picker', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Add Agent' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByText('Beta'));

    expect(gcs.state.addAgentToRoom).toHaveBeenCalledWith('r1', 'a2');
    expect(screen.queryByRole('dialog', { name: 'Add Agent to Room' })).toBeNull();
  });

  it('says so when every agent is already in the room', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1', 'a2', 'a3'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Add Agent' }));

    expect(within(screen.getByRole('dialog')).getByText('All agents are already in this room.')).toBeTruthy();
  });

  it('toggles the room settings dialog', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    expect(screen.queryByRole('dialog', { name: 'Room Settings' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('dialog', { name: 'Room Settings' })).toBeTruthy();
  });

  it('explains the round-robin conversation in an empty room', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    expect(screen.getByText('Start a group conversation')).toBeTruthy();
    expect(screen.getByText('Send a message and all agents in the room will respond.')).toBeTruthy();
  });

  it('explains the judge flow in an empty judge-jury room', () => {
    gcs.state.rooms = {
      r1: room({ mode: 'judge-jury', agentIds: ['a1', 'a2'], judgeAgentId: 'a1', juryAgentIds: ['a2'] }),
    };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    expect(screen.getByText(/the Judge plans the work/)).toBeTruthy();
  });

  it('renders each message with its author', () => {
    // No roster agents, so "Alpha" can only come from the message itself.
    gcs.state.rooms = { r1: room({ agentIds: [], messages: [message({ agentName: 'Alpha', content: 'a reply' })] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    expect(screen.getByText('Alpha')).toBeTruthy();
    expect(screen.getByText('a reply')).toBeTruthy();
  });

  it('shows the streamed text for an in-flight message', () => {
    gcs.state.rooms = { r1: room({ messages: [message({ agentName: 'Alpha', content: '' })] }) };
    gcs.state.currentRoomId = 'r1';
    gcs.state.isGenerating = true;
    gcs.state.streamingContents = { m1: 'partial…' };
    render(<GroupChatPanel />);

    expect(screen.getByText('partial…')).toBeTruthy();
  });

  it('shows an ellipsis while a placeholder has no tokens yet', () => {
    gcs.state.rooms = { r1: room({ messages: [message({ agentName: 'Alpha', content: '' })] }) };
    gcs.state.currentRoomId = 'r1';
    gcs.state.isGenerating = true;
    render(<GroupChatPanel />);

    expect(screen.getByText('...')).toBeTruthy();
  });

  it('disables send until there is something to send', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    expect(sendButton().disabled).toBe(true);

    fireEvent.change(composer(), { target: { value: '   ' } });
    expect(sendButton().disabled).toBe(true);

    fireEvent.change(composer(), { target: { value: 'hi' } });
    expect(sendButton().disabled).toBe(false);
  });

  it('locks the composer while a conversation is running', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    gcs.state.isGenerating = true;
    render(<GroupChatPanel />);

    expect(composer().disabled).toBe(true);
    expect(sendButton().disabled).toBe(true);
  });

  it('prompts differently for the two conversation modes', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    const { unmount } = render(<GroupChatPanel />);
    expect(screen.getByPlaceholderText('Send a message to all agents...')).toBeTruthy();
    unmount();

    gcs.state.rooms = {
      r1: room({ mode: 'judge-jury', agentIds: ['a1', 'a2'], judgeAgentId: 'a1', juryAgentIds: ['a2'] }),
    };
    render(<GroupChatPanel />);
    expect(screen.getByPlaceholderText('Send a task — the Judge will decide who speaks...')).toBeTruthy();
  });

  it('counts the recipients under the composer', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1', 'a2'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    expect(screen.getByText('Message will be sent to all 2 agents in the room')).toBeTruthy();
  });

  it('adds the user message and resets the orchestrator display', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    fireEvent.change(composer(), { target: { value: '  hello  ' } });
    fireEvent.click(sendButton());

    expect(gcs.state.addMessage).toHaveBeenCalledWith(
      'r1',
      expect.objectContaining({ id: 'user-1', roomId: 'r1', role: 'user', content: 'hello' }),
    );
    expect(gcs.state.setIsGenerating).toHaveBeenCalledWith(true);
    expect(gcs.state.clearStreamingContents).toHaveBeenCalled();
    expect(gcs.state.setCurrentSpeakingAgent).toHaveBeenCalledWith(null);
    expect(gcs.state.setCurrentRound).toHaveBeenCalledWith(0);
    expect(gcs.state.setTotalRounds).toHaveBeenCalledWith(0);
    expect(gcs.state.setTurnProgress).toHaveBeenCalledWith('');
    expect(gcs.state.setJudgeDecision).toHaveBeenCalledWith(null);
    expect(composer().value).toBe('');
  });

  it('builds the round-robin request from the room', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1'], systemPrompt: 'be nice' }) };
    gcs.state.currentRoomId = 'r1';
    gcs.state.conversationRounds = 3;
    render(<GroupChatPanel />);

    fireEvent.change(composer(), { target: { value: 'go' } });
    fireEvent.click(sendButton());

    const request = openGroupChatStream.mock.calls[0]![0];
    expect(request.mode).toBe('round-robin');
    expect(request.rounds).toBe(3);
    expect(request.agentOrder).toEqual(['a1']);
    expect(request.systemPrompt).toBe('be nice');
    expect(request.agents).toHaveLength(1);
  });

  it('builds the judge-jury request with the bench and budgets', () => {
    gcs.state.rooms = {
      r1: room({
        mode: 'judge-jury',
        agentIds: ['a1', 'a2'],
        judgeAgentId: 'a1',
        juryAgentIds: ['a2'],
        maxRounds: 2,
        maxTurns: 5,
      }),
    };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    fireEvent.change(composer(), { target: { value: 'go' } });
    fireEvent.click(sendButton());

    const request = openGroupChatStream.mock.calls[0]![0];
    expect(request.mode).toBe('judge-jury');
    expect(request.judgeAgentId).toBe('a1');
    expect(request.juryAgentIds).toEqual(['a2']);
    expect(request.maxRounds).toBe(2);
    expect(request.maxTurns).toBe(5);
  });

  it('sends on Enter but not on Shift+Enter', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    fireEvent.change(composer(), { target: { value: 'go' } });
    fireEvent.keyDown(composer(), { key: 'Enter', shiftKey: true });
    expect(openGroupChatStream).not.toHaveBeenCalled();

    fireEvent.keyDown(composer(), { key: 'Enter' });
    expect(openGroupChatStream).toHaveBeenCalledTimes(1);
  });

  it('shows who is speaking and the progress line', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    gcs.state.isGenerating = true;
    gcs.state.currentSpeakingAgentId = 'a1';
    gcs.state.turnProgress = 'Round 1 of 1 • 1 of 1';
    render(<GroupChatPanel />);

    expect(screen.getByText('Alpha is speaking...')).toBeTruthy();
    expect(screen.getByText(/Round 1 of 1/)).toBeTruthy();
  });

  it('calls out the judge when the judge is speaking', () => {
    gcs.state.rooms = {
      r1: room({ mode: 'judge-jury', agentIds: ['a1', 'a2'], judgeAgentId: 'a1', juryAgentIds: ['a2'] }),
    };
    gcs.state.currentRoomId = 'r1';
    gcs.state.isGenerating = true;
    gcs.state.currentSpeakingAgentId = 'a1';
    render(<GroupChatPanel />);

    expect(screen.getByText('Judge is speaking...')).toBeTruthy();
  });

  it('shows the judge reasoning beside the progress', () => {
    gcs.state.rooms = {
      r1: room({ mode: 'judge-jury', agentIds: ['a1', 'a2'], judgeAgentId: 'a1', juryAgentIds: ['a2'] }),
    };
    gcs.state.currentRoomId = 'r1';
    gcs.state.isGenerating = true;
    gcs.state.currentSpeakingAgentId = 'a2';
    gcs.state.turnProgress = 'Round 1/2 • Turn 1/5';
    gcs.state.lastJudgeDecision = { agentId: 'a2', agentName: 'Beta', reason: 'needs a reviewer' };
    render(<GroupChatPanel />);

    expect(screen.getByText(/needs a reviewer/)).toBeTruthy();
  });

  it('adds a placeholder bound to the server message id', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);
    send();

    act(() => stream().onTurnStarted(turn()));

    expect(gcs.state.addMessage).toHaveBeenCalledWith(
      'r1',
      expect.objectContaining({
        id: 'srv-1',
        role: 'assistant',
        agentId: 'a1',
        agentName: 'Alpha',
        content: '',
        agentColor: 'linear-gradient(135deg, #111111, #222222)',
      }),
    );
    expect(gcs.state.setCurrentSpeakingAgent).toHaveBeenCalledWith('a1');
    expect(gcs.state.setCurrentRound).toHaveBeenCalledWith(1);
    expect(gcs.state.setTotalRounds).toHaveBeenCalledWith(1);
    expect(gcs.state.setTurnProgress).toHaveBeenCalledWith('Round 1 of 1 • 1 of 1');
  });

  it('includes the turn budget in the progress line for judge-jury', () => {
    gcs.state.rooms = {
      r1: room({
        mode: 'judge-jury',
        agentIds: ['a1', 'a2'],
        judgeAgentId: 'a1',
        juryAgentIds: ['a2'],
        maxRounds: 2,
        maxTurns: 5,
      }),
    };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);
    send();

    act(() => stream().onTurnStarted(turn({ round: 1, totalRounds: 2, turnIndex: 0 })));

    expect(gcs.state.setTurnProgress).toHaveBeenCalledWith('Round 1/2 • Turn 1/5');
  });

  it('records the judge decision for the progress bar', () => {
    gcs.state.rooms = {
      r1: room({ mode: 'judge-jury', agentIds: ['a1', 'a2'], judgeAgentId: 'a1', juryAgentIds: ['a2'] }),
    };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);
    send();

    act(() =>
      stream().onJudgeDecision?.({
        roomId: 'r1',
        round: 1,
        turnIndex: 0,
        action: 'speak',
        decidedAgentId: 'a2',
        decidedAgentName: 'Beta',
        reason: 'needs a reviewer',
      }),
    );

    expect(gcs.state.setJudgeDecision).toHaveBeenCalledWith({
      agentId: 'a2',
      agentName: 'Beta',
      reason: 'needs a reviewer',
    });
  });

  it('appends streamed tokens to their message', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);
    send();

    act(() => stream().onToken({ roomId: 'r1', agentId: 'a1', messageId: 'srv-1', token: 'hi' }));

    expect(gcs.state.appendStreamingContentFor).toHaveBeenCalledWith('srv-1', 'hi');
  });

  it('commits the final turn content and clears its buffer', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);
    send();

    act(() => stream().onTurnCompleted(turn({ status: 'completed', content: 'final answer' })));

    expect(gcs.state.setMessageContent).toHaveBeenCalledWith('r1', 'srv-1', 'final answer');
    expect(gcs.state.setStreamingContentFor).toHaveBeenCalledWith('srv-1', '');
  });

  it('replaces the room from the server when the stream finishes', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);
    send();

    const finals = [message({ id: 'm9', content: 'done' })];
    act(() => stream().onFinished(finals));

    expect(gcs.state.updateRoomFromServer).toHaveBeenCalledWith('r1', finals);
    expect(gcs.state.setIsGenerating).toHaveBeenLastCalledWith(false);
    expect(gcs.state.setCurrentSpeakingAgent).toHaveBeenLastCalledWith(null);
    expect(gcs.state.setTurnProgress).toHaveBeenLastCalledWith('');
  });

  it('drops the empty placeholders when the stream errors', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);
    send();

    act(() => stream().onError('boom'));

    expect(gcs.state.removeEmptyAssistantMessages).toHaveBeenCalledWith('r1');
    expect(gcs.state.setIsGenerating).toHaveBeenLastCalledWith(false);
    consoleError.mockRestore();
  });

  it('stops generating when the socket closes', () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);
    send();

    act(() => stream().onClose?.());

    expect(gcs.state.setIsGenerating).toHaveBeenLastCalledWith(false);
  });

  it('disposes the stream on unmount', () => {
    const dispose = vi.fn();
    openGroupChatStream.mockReturnValue(dispose);
    gcs.state.rooms = { r1: room({ agentIds: ['a1'] }) };
    gcs.state.currentRoomId = 'r1';
    const { unmount } = render(<GroupChatPanel />);
    send();
    expect(dispose).not.toHaveBeenCalled();

    unmount();

    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('has no accessibility violations', async () => {
    gcs.state.rooms = { r1: room({ agentIds: ['a1', 'a2'] }) };
    gcs.state.currentRoomId = 'r1';
    render(<GroupChatPanel />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
