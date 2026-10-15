import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { Agent, Skill } from '@lofiaistudio/shared';
import { axeViolations, describeViolations } from '@/test/axe';
import { NodePicker } from './NodePicker';

const SKILLS = [
  { id: 's1', name: 'Check Ollama health', enabled: true },
  { id: 's2', name: 'Disabled skill', enabled: false },
] as Skill[];

const AGENTS = [{ id: 'a1', name: 'Qwen', role: 'reasoner' }] as Agent[];

function renderPicker(overrides: Partial<Parameters<typeof NodePicker>[0]> = {}) {
  const props = {
    anchor: { left: 10, top: 10 },
    skills: SKILLS,
    agents: AGENTS,
    onPick: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  render(<NodePicker {...props} />);
  return props;
}

describe('NodePicker', () => {
  it('lists the catalogue by category and the installed skills and agents', () => {
    renderPicker();

    expect(screen.getByText('Trigger')).toBeTruthy();
    expect(screen.getByText('Logic')).toBeTruthy();
    expect(screen.getByText('Check Ollama health')).toBeTruthy();
    expect(screen.getByText('Qwen')).toBeTruthy();
  });

  it('leaves out skills that are switched off', () => {
    renderPicker();

    expect(screen.queryByText('Disabled skill')).toBeNull();
  });

  it('filters by label and by node type', () => {
    renderPicker();

    fireEvent.change(screen.getByLabelText('Search nodes'), { target: { value: 'http' } });

    expect(screen.getByText('HTTP request')).toBeTruthy();
    expect(screen.queryByText('Branch')).toBeNull();
    expect(screen.queryByText('Qwen')).toBeNull();
  });

  it('says so when nothing matches', () => {
    renderPicker();

    fireEvent.change(screen.getByLabelText('Search nodes'), { target: { value: 'zzz' } });

    expect(screen.getByText('No matches')).toBeTruthy();
  });

  it('picks a catalogue row with the keyboard', () => {
    const props = renderPicker();

    fireEvent.keyDown(screen.getByLabelText('Search nodes'), { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByLabelText('Search nodes'), { key: 'Enter' });

    expect(props.onPick).toHaveBeenCalledWith({
      type: 'trigger.schedule',
      label: 'Schedule',
      config: {},
    });
  });

  it('picks a skill together with the config that identifies it', () => {
    const props = renderPicker();

    fireEvent.click(screen.getByText('Check Ollama health'));

    expect(props.onPick).toHaveBeenCalledWith({
      type: 'skill',
      label: 'Check Ollama health',
      config: { skillId: 's1' },
    });
  });

  it('closes on Escape without picking anything', () => {
    const props = renderPicker();

    fireEvent.keyDown(screen.getByLabelText('Search nodes'), { key: 'Escape' });

    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(props.onPick).not.toHaveBeenCalled();
  });

  it('has no accessibility violations', async () => {
    renderPicker();

    expect(describeViolations(await axeViolations(document.body))).toBe('');
    expect(within(screen.getByTestId('node-picker')).getByText('Model')).toBeTruthy();
  });
});
