import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { Agent, GroupChatRoom } from '@lofiaistudio/shared';
import { RoomSettingsDialog } from './RoomSettingsDialog';
import { axeViolations, describeViolations } from '@/test/axe';

const store = vi.hoisted(() => ({
  conversationRounds: 2,
  setConversationRounds: vi.fn(),
  setRoomMode: vi.fn(),
  setRoomJudge: vi.fn(),
  setRoomJury: vi.fn(),
  setRoomLimits: vi.fn(),
}));

vi.mock('@/stores', () => ({
  useGroupChatStore: (selector: (state: typeof store) => unknown) => selector(store),
}));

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

const AGENTS = [
  agent(),
  agent({ id: 'a2', name: 'Beta', role: 'reviewer', avatar: 'B' }),
  agent({ id: 'a3', name: 'Gamma', role: 'planner', avatar: 'G' }),
];

function room(overrides: Partial<GroupChatRoom> = {}): GroupChatRoom {
  return {
    id: 'r1',
    name: 'Debate',
    description: '',
    agentIds: ['a1', 'a2', 'a3'],
    messages: [],
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    systemPrompt: '',
    ...overrides,
  };
}

/** A room already configured for Judge & Jury. */
const JUDGE_ROOM = room({ mode: 'judge-jury', judgeAgentId: 'a1', juryAgentIds: ['a2'], maxRounds: 4, maxTurns: 8 });

function renderRoom(target: GroupChatRoom = room(), onClose = vi.fn()) {
  render(<RoomSettingsDialog room={target} agents={AGENTS} onClose={onClose} />);
  return onClose;
}

/** Clicks the row for `name` in the `index`-th agent list. */
function clickAgentRow(name: string, index = 0) {
  const nameEl = screen.getAllByText(name)[index];
  if (!nameEl) throw new Error(`No agent row "${name}" at index ${index}`);
  fireEvent.click(nameEl.parentElement!.parentElement!);
}

/**
 * The header dismiss control. Queried structurally rather than by role+name:
 * the icon-only X buttons have no accessible name yet (flagged as an a11y gap
 * for the bucket-2 pass).
 */
function closeButton(): HTMLButtonElement {
  const button = screen.getByRole('dialog').querySelector('button');
  if (!button) throw new Error('No dismiss control found');
  return button;
}

describe('RoomSettingsDialog', () => {
  beforeEach(() => {
    store.conversationRounds = 2;
    store.setConversationRounds.mockReset();
    store.setRoomMode.mockReset();
    store.setRoomJudge.mockReset();
    store.setRoomJury.mockReset();
    store.setRoomLimits.mockReset();
  });

  it('renders an accessible, labelled dialog', () => {
    renderRoom();

    expect(screen.getByRole('dialog', { name: 'Room Settings' })).toBeTruthy();
    expect(screen.getByText("Change this room's conversation mode, participants and limits.")).toBeTruthy();
  });

  it('shows the round-robin controls for a room with no mode', () => {
    renderRoom();

    expect(screen.getByText('Conversation Rounds')).toBeTruthy();
    expect(screen.getByText('Turn Order')).toBeTruthy();
    expect(screen.queryByText('Judge Agent')).toBeNull();
  });

  it('lists the roster in turn order', () => {
    renderRoom();

    expect(screen.getByText('1. Alpha')).toBeTruthy();
    expect(screen.getByText('2. Beta')).toBeTruthy();
    expect(screen.getByText('3. Gamma')).toBeTruthy();
  });

  it('describes a single round differently from several', () => {
    store.conversationRounds = 1;
    const { unmount } = render(<RoomSettingsDialog room={room()} agents={AGENTS} onClose={() => {}} />);
    expect(screen.getByText('Each agent will speak once per message.')).toBeTruthy();
    unmount();

    store.conversationRounds = 3;
    render(<RoomSettingsDialog room={room()} agents={AGENTS} onClose={() => {}} />);
    expect(screen.getByText('Each agent will speak 3 times per message, enabling multi-turn debate.')).toBeTruthy();
  });

  it('writes the conversation rounds to the store', () => {
    renderRoom();

    fireEvent.change(screen.getByRole('slider'), { target: { value: '5' } });

    expect(store.setConversationRounds).toHaveBeenCalledWith(5);
  });

  it('switches the room mode', () => {
    renderRoom();

    fireEvent.click(screen.getByRole('button', { name: 'Judge & Jury' }));

    expect(store.setRoomMode).toHaveBeenCalledWith('r1', 'judge-jury');
  });

  it('shows the Judge and Jury controls for a judge-jury room', () => {
    renderRoom(JUDGE_ROOM);

    expect(screen.getByText('Judge Agent')).toBeTruthy();
    expect(screen.getByText('Jury Agents (1 selected)')).toBeTruthy();
    expect(screen.getByText('Max Review Cycles')).toBeTruthy();
    expect(screen.getByText('Max Total Messages (judge + jury)')).toBeTruthy();
    expect(screen.queryByText('Turn Order')).toBeNull();
    expect(screen.queryByText('Conversation Rounds')).toBeNull();
  });

  it('ticks the current Judge and clears it when re-clicked', () => {
    renderRoom(JUDGE_ROOM);

    const judgeAlpha = screen.getAllByText('Alpha')[0]!.parentElement!.parentElement!;
    expect(judgeAlpha.textContent).toContain('✓');

    fireEvent.click(judgeAlpha);

    expect(store.setRoomJudge).toHaveBeenCalledWith('r1', null);
  });

  it('promotes a different agent to Judge', () => {
    renderRoom(JUDGE_ROOM);

    clickAgentRow('Gamma', 0);

    expect(store.setRoomJudge).toHaveBeenCalledWith('r1', 'a3');
  });

  it('toggles a juror on and off', () => {
    renderRoom(JUDGE_ROOM);

    clickAgentRow('Gamma', 1);
    expect(store.setRoomJury).toHaveBeenLastCalledWith('r1', ['a2', 'a3']);

    clickAgentRow('Beta', 1);
    expect(store.setRoomJury).toHaveBeenLastCalledWith('r1', []);
  });

  it('disables the Judge row in the jury list', () => {
    renderRoom(JUDGE_ROOM);

    const juryAlpha = screen.getAllByText('Alpha')[1]!.parentElement!.parentElement!;
    // Rows are real buttons now, so `disabled` carries the state.
    expect((juryAlpha as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(juryAlpha);
    expect(store.setRoomJury).not.toHaveBeenCalled();
  });

  it('writes each limit while preserving the other', () => {
    renderRoom(JUDGE_ROOM);

    const sliders = screen.getAllByRole('slider');
    fireEvent.change(sliders[0]!, { target: { value: '6' } });
    expect(store.setRoomLimits).toHaveBeenLastCalledWith('r1', { maxRounds: 6, maxTurns: 8 });

    fireEvent.change(sliders[1]!, { target: { value: '15' } });
    expect(store.setRoomLimits).toHaveBeenLastCalledWith('r1', { maxRounds: 4, maxTurns: 15 });
  });

  it('warns when a judge-jury room has no jury yet', () => {
    renderRoom(room({ mode: 'judge-jury', judgeAgentId: 'a1', juryAgentIds: [] }));

    expect(screen.getByText(/Pick a Judge and at least one juror/)).toBeTruthy();
  });

  it('warns when a judge-jury room has no Judge yet', () => {
    renderRoom(room({ mode: 'judge-jury', juryAgentIds: ['a2'] }));

    expect(screen.getByText(/Pick a Judge and at least one juror/)).toBeTruthy();
  });

  it('stays quiet once the room is complete', () => {
    renderRoom(JUDGE_ROOM);

    expect(screen.queryByText(/Pick a Judge and at least one juror/)).toBeNull();
  });

  it('treats a legacy room with no mode as round-robin', () => {
    renderRoom(room({ agentIds: ['a1'] }));

    expect(screen.getByText('Conversation Rounds')).toBeTruthy();
  });

  it('closes when the dismiss control is used', () => {
    const onClose = renderRoom();

    fireEvent.click(closeButton());

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('has no accessibility violations', async () => {
    renderRoom();

    // `document.body`, not the render container: the dialog portals, so a scoped
    // check would silently report clean (see `test/axe.ts`).
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });

  it('has no accessibility violations in judge & jury mode', async () => {
    // The default fixture is round-robin, which hides the LimitSlider pair and the
    // judge/jury AgentPickers. Checking only the default left both unguarded.
    renderRoom(JUDGE_ROOM);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
