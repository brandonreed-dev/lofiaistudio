import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { Agent } from '@lofiaistudio/shared';
import { CreateRoomDialog } from './CreateRoomDialog';
import type { RoomDraft } from '@/lib/groupChat/roomConfig';
import { axeViolations, describeViolations } from '@/test/axe';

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

function nameInput(): HTMLInputElement {
  return screen.getByLabelText('Room name') as HTMLInputElement;
}

function createButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Create Room' }) as HTMLButtonElement;
}

/** The draft handed to `onCreate`. */
function createdDraft(onCreate: ReturnType<typeof vi.fn>): RoomDraft {
  return onCreate.mock.calls[0]![0] as RoomDraft;
}

/** Switches the dialog into Judge & Jury mode. */
function useJudgeJury() {
  fireEvent.click(screen.getByRole('button', { name: 'Judge & Jury' }));
}

/**
 * The header dismiss control. Queried structurally rather than by role+name:
 * the icon-only X buttons have no accessible name yet (flagged as an a11y gap
 * for the bucket-2 pass), so `getByRole('button', { name: ... })` would fail.
 */
function closeButton(): HTMLButtonElement {
  const button = screen.getByRole('dialog').querySelector('button');
  if (!button) throw new Error('No dismiss control found');
  return button;
}

/** Clicks the row for `name` in the `index`-th agent list. */
function clickAgentRow(name: string, index = 0) {
  const nameEl = screen.getAllByText(name)[index];
  if (!nameEl) throw new Error(`No agent row "${name}" at index ${index}`);
  fireEvent.click(nameEl.parentElement!.parentElement!);
}

describe('CreateRoomDialog', () => {
  it('renders an accessible, labelled dialog', () => {
    render(<CreateRoomDialog agents={AGENTS} onCreate={() => {}} onClose={() => {}} />);

    expect(screen.getByRole('dialog', { name: 'Create Group Room' })).toBeTruthy();
    expect(
      screen.getByText('Name the room, choose a conversation mode and pick the agents that take part.'),
    ).toBeTruthy();
  });

  it('starts in round-robin mode with the roster picker', () => {
    render(<CreateRoomDialog agents={AGENTS} onCreate={() => {}} onClose={() => {}} />);

    expect(screen.getByText('Select Agents (0 selected)')).toBeTruthy();
    expect(screen.queryByText(/Judge Agent/)).toBeNull();
  });

  it('blocks creation until the room is valid', () => {
    render(<CreateRoomDialog agents={AGENTS} onCreate={() => {}} onClose={() => {}} />);

    expect(createButton().disabled).toBe(true);
    expect(screen.getByText('Room name is required.')).toBeTruthy();

    fireEvent.change(nameInput(), { target: { value: 'Debate' } });
    expect(screen.getByText('Select at least one agent.')).toBeTruthy();
    expect(createButton().disabled).toBe(true);

    fireEvent.click(screen.getByText('Alpha'));
    expect(screen.queryByText('Select at least one agent.')).toBeNull();
    expect(createButton().disabled).toBe(false);
  });

  it('treats a whitespace-only name as missing', () => {
    render(<CreateRoomDialog agents={AGENTS} onCreate={() => {}} onClose={() => {}} />);

    fireEvent.change(nameInput(), { target: { value: '   ' } });

    expect(screen.getByText('Room name is required.')).toBeTruthy();
    expect(createButton().disabled).toBe(true);
  });

  it('emits the full round-robin draft', () => {
    const onCreate = vi.fn();
    render(<CreateRoomDialog agents={AGENTS} onCreate={onCreate} onClose={() => {}} />);

    fireEvent.change(nameInput(), { target: { value: 'Debate' } });
    fireEvent.change(screen.getByLabelText('Room description'), { target: { value: 'weekly sync' } });
    fireEvent.click(screen.getByText('Alpha'));
    fireEvent.click(screen.getByText('Gamma'));
    fireEvent.click(createButton());

    expect(createdDraft(onCreate)).toEqual({
      name: 'Debate',
      description: 'weekly sync',
      mode: 'round-robin',
      agentIds: ['a1', 'a3'],
      judgeAgentId: null,
      juryAgentIds: [],
      maxRounds: 3,
      maxTurns: 12,
    });
  });

  it('toggles a selected agent back off', () => {
    const onCreate = vi.fn();
    render(<CreateRoomDialog agents={AGENTS} onCreate={onCreate} onClose={() => {}} />);

    fireEvent.change(nameInput(), { target: { value: 'Debate' } });
    fireEvent.click(screen.getByText('Alpha'));
    fireEvent.click(screen.getByText('Beta'));
    fireEvent.click(screen.getByText('Alpha'));
    fireEvent.click(createButton());

    expect(createdDraft(onCreate).agentIds).toEqual(['a2']);
  });

  it('swaps in the Judge and Jury pickers in judge-jury mode', () => {
    render(<CreateRoomDialog agents={AGENTS} onCreate={() => {}} onClose={() => {}} />);

    useJudgeJury();

    expect(screen.getByText('Judge Agent (select one)')).toBeTruthy();
    expect(screen.getByText('Jury Agents (0 selected)')).toBeTruthy();
    expect(screen.queryByText(/Select Agents/)).toBeNull();
  });

  it('requires a Judge and at least one juror in judge-jury mode', () => {
    render(<CreateRoomDialog agents={AGENTS} onCreate={() => {}} onClose={() => {}} />);

    fireEvent.change(nameInput(), { target: { value: 'Panel' } });
    useJudgeJury();
    expect(screen.getByText('Select a Judge agent.')).toBeTruthy();

    clickAgentRow('Alpha');
    expect(screen.getByText('Select at least one jury agent.')).toBeTruthy();
    expect(createButton().disabled).toBe(true);

    clickAgentRow('Beta', 1);
    expect(createButton().disabled).toBe(false);
  });

  it('keeps the Judge out of the jury', () => {
    render(<CreateRoomDialog agents={AGENTS} onCreate={() => {}} onClose={() => {}} />);

    fireEvent.change(nameInput(), { target: { value: 'Panel' } });
    useJudgeJury();
    // Make Alpha a juror first, then promote it to Judge.
    clickAgentRow('Alpha', 1);
    clickAgentRow('Beta', 1);
    expect(screen.getByText('Jury Agents (2 selected)')).toBeTruthy();

    clickAgentRow('Alpha', 0);

    expect(screen.getByText('Judge Agent (1 selected)')).toBeTruthy();
    expect(screen.getByText('Jury Agents (1 selected)')).toBeTruthy();
  });

  it('disables the Judge row in the jury list', () => {
    render(<CreateRoomDialog agents={AGENTS} onCreate={() => {}} onClose={() => {}} />);

    useJudgeJury();
    clickAgentRow('Alpha', 0);

    const juryAlpha = screen.getAllByText('Alpha')[1]!.parentElement!.parentElement!;
    // Rows are real buttons now, so `disabled` carries the state.
    expect((juryAlpha as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(juryAlpha);
    expect(screen.getByText('Jury Agents (0 selected)')).toBeTruthy();
  });

  it('clears the Judge when switching back to round-robin', () => {
    const onCreate = vi.fn();
    render(<CreateRoomDialog agents={AGENTS} onCreate={onCreate} onClose={() => {}} />);

    fireEvent.change(nameInput(), { target: { value: 'Panel' } });
    useJudgeJury();
    clickAgentRow('Alpha', 0);
    clickAgentRow('Beta', 1);
    fireEvent.click(screen.getByRole('button', { name: 'Round Robin' }));
    clickAgentRow('Gamma');
    fireEvent.click(createButton());

    const draft = createdDraft(onCreate);
    expect(draft.mode).toBe('round-robin');
    // A Judge is meaningless outside judge-jury mode, so it is dropped...
    expect(draft.judgeAgentId).toBeNull();
    // ...and the round-robin roster is the one that was picked here, not the
    // judge-jury pair. The retained jury list is inert: `configForDraft`
    // returns a bare `{ mode: 'round-robin' }` and `rosterForDraft` reads
    // `agentIds` only.
    expect(draft.agentIds).toEqual(['a3']);
  });

  it('remembers the jury when switching back to judge-jury', () => {
    render(<CreateRoomDialog agents={AGENTS} onCreate={() => {}} onClose={() => {}} />);

    fireEvent.change(nameInput(), { target: { value: 'Panel' } });
    useJudgeJury();
    clickAgentRow('Beta', 1);
    clickAgentRow('Gamma', 1);
    expect(screen.getByText('Jury Agents (2 selected)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Round Robin' }));
    useJudgeJury();

    // The jury survives a mode round-trip, so the judge just needs re-picking.
    expect(screen.getByText('Judge Agent (select one)')).toBeTruthy();
    expect(screen.getByText('Jury Agents (2 selected)')).toBeTruthy();
  });

  it('emits the Judge & Jury roster and budgets', () => {
    const onCreate = vi.fn();
    render(<CreateRoomDialog agents={AGENTS} onCreate={onCreate} onClose={() => {}} />);

    fireEvent.change(nameInput(), { target: { value: 'Panel' } });
    useJudgeJury();
    clickAgentRow('Alpha', 0);
    clickAgentRow('Beta', 1);

    const sliders = screen.getAllByRole('slider');
    fireEvent.change(sliders[0]!, { target: { value: '5' } });
    fireEvent.change(sliders[1]!, { target: { value: '20' } });
    fireEvent.click(createButton());

    const draft = createdDraft(onCreate);
    expect(draft.mode).toBe('judge-jury');
    expect(draft.judgeAgentId).toBe('a1');
    expect(draft.juryAgentIds).toEqual(['a2']);
    expect(draft.maxRounds).toBe(5);
    expect(draft.maxTurns).toBe(20);
  });

  it('pluralises the review-cycle hint', () => {
    render(<CreateRoomDialog agents={AGENTS} onCreate={() => {}} onClose={() => {}} />);
    useJudgeJury();

    expect(screen.getByText('The Judge reviews the jury up to 3 times.')).toBeTruthy();

    fireEvent.change(screen.getAllByRole('slider')[0]!, { target: { value: '1' } });
    expect(screen.getByText('The Judge reviews the jury up to 1 time.')).toBeTruthy();
  });

  it('closes without creating when cancelled', () => {
    const onCreate = vi.fn();
    const onClose = vi.fn();
    render(<CreateRoomDialog agents={AGENTS} onCreate={onCreate} onClose={onClose} />);

    fireEvent.change(nameInput(), { target: { value: 'Debate' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onCreate).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes without creating when the dismiss control is used', () => {
    const onCreate = vi.fn();
    const onClose = vi.fn();
    render(<CreateRoomDialog agents={AGENTS} onCreate={onCreate} onClose={onClose} />);

    fireEvent.click(closeButton());

    expect(onCreate).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('has no accessibility violations', async () => {
    render(<CreateRoomDialog agents={AGENTS} onCreate={() => {}} onClose={() => {}} />);

    // `document.body`, not the render container: the dialog portals, so a scoped
    // check would silently report clean (see `test/axe.ts`).
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });

  it('has no accessibility violations in judge & jury mode', async () => {
    // The default render is round-robin, which hides the LimitSlider pair and the
    // judge/jury AgentPickers. Checking only the default state left both unguarded.
    render(<CreateRoomDialog agents={AGENTS} onCreate={() => {}} onClose={() => {}} />);
    useJudgeJury();

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
