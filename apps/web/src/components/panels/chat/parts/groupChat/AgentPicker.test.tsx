import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { Agent } from '@lofiaistudio/shared';
import { AgentAvatar, AgentPicker } from './AgentPicker';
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

/** Walks up from the agent's name to the clickable row element. */
function rowFor(name: string): HTMLElement {
  const row = screen.getByText(name).parentElement?.parentElement;
  if (!row) throw new Error(`No row found for agent "${name}"`);
  return row;
}

describe('AgentPicker', () => {
  it('renders every agent with its role', () => {
    render(
      <AgentPicker
        agents={[agent(), agent({ id: 'a2', name: 'Beta', role: 'reviewer' })]}
        selectedIds={[]}
        onToggle={() => {}}
      />,
    );

    expect(screen.getByText('Alpha')).toBeTruthy();
    expect(screen.getByText('writer')).toBeTruthy();
    expect(screen.getByText('Beta')).toBeTruthy();
    expect(screen.getByText('reviewer')).toBeTruthy();
  });

  it('shows a default empty message when there are no agents', () => {
    render(<AgentPicker agents={[]} selectedIds={[]} onToggle={() => {}} />);

    expect(screen.getByText('No agents available. Create agents first in the Agents panel.')).toBeTruthy();
  });

  it('shows a caller-supplied empty message', () => {
    render(
      <AgentPicker agents={[]} selectedIds={[]} onToggle={() => {}} emptyMessage="Add an agent to this room first." />,
    );

    expect(screen.getByText('Add an agent to this room first.')).toBeTruthy();
  });

  it('ticks the agents that are selected', () => {
    render(
      <AgentPicker agents={[agent(), agent({ id: 'a2', name: 'Beta' })]} selectedIds={['a2']} onToggle={() => {}} />,
    );

    expect(screen.getAllByText('✓')).toHaveLength(1);
    expect(rowFor('Beta').textContent).toContain('✓');
    expect(rowFor('Alpha').textContent).not.toContain('✓');
  });

  it('reports a toggle with the agent id when a row is clicked', () => {
    const onToggle = vi.fn();
    render(<AgentPicker agents={[agent()]} selectedIds={[]} onToggle={onToggle} />);

    fireEvent.click(screen.getByText('Alpha'));

    expect(onToggle).toHaveBeenCalledWith('a1');
  });

  it('does not report a toggle for a disabled agent', () => {
    const onToggle = vi.fn();
    render(<AgentPicker agents={[agent()]} selectedIds={[]} onToggle={onToggle} disabledIds={['a1']} />);

    fireEvent.click(screen.getByText('Alpha'));

    expect(onToggle).not.toHaveBeenCalled();
  });

  it('greys out disabled agents and leaves the rest clickable', () => {
    render(
      <AgentPicker
        agents={[agent(), agent({ id: 'a2', name: 'Beta' })]}
        selectedIds={[]}
        onToggle={() => {}}
        disabledIds={['a1']}
      />,
    );

    // The rows are real buttons now, so `disabled` carries the state and the
    // browser handles the pointer/keyboard behaviour — no inline cursor needed.
    expect((rowFor('Alpha') as HTMLButtonElement).disabled).toBe(true);
    expect(rowFor('Alpha').style.opacity).toBe('0.45');
    expect((rowFor('Beta') as HTMLButtonElement).disabled).toBe(false);
    expect(rowFor('Beta').style.opacity).toBe('1');
  });

  it('highlights selected rows', () => {
    render(<AgentPicker agents={[agent()]} selectedIds={['a1']} onToggle={() => {}} />);

    expect(rowFor('Alpha').style.background).toBe('var(--bg-4)');
  });

  it('applies the max height to the scroll container', () => {
    const { container, rerender } = render(<AgentPicker agents={[agent()]} selectedIds={[]} onToggle={() => {}} />);
    expect((container.firstElementChild as HTMLElement).style.maxHeight).toBe('240px');

    rerender(<AgentPicker agents={[agent()]} selectedIds={[]} onToggle={() => {}} maxHeight={100} />);
    expect((container.firstElementChild as HTMLElement).style.maxHeight).toBe('100px');
  });
});

describe('AgentAvatar', () => {
  it('renders the agent initials on a gradient', () => {
    render(<AgentAvatar agent={agent()} />);

    const avatar = screen.getByText('A');
    expect(avatar.style.background).toContain('linear-gradient(135deg');
    expect(avatar.style.borderRadius).toBe('50%');
  });

  it('scales with the size prop but never below an 8px glyph', () => {
    const { rerender } = render(<AgentAvatar agent={agent()} />);
    expect(screen.getByText('A').style.fontSize).toBe('9px');
    expect(screen.getByText('A').style.width).toBe('22px');

    rerender(<AgentAvatar agent={agent()} size={8} />);
    expect(screen.getByText('A').style.fontSize).toBe('8px');
    expect(screen.getByText('A').style.width).toBe('8px');
  });

  it('has no accessibility violations', async () => {
    render(<AgentPicker agents={[agent()]} selectedIds={['a1']} onToggle={() => {}} />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
