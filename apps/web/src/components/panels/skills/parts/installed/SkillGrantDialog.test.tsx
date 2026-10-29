import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Agent } from '@lofiaistudio/shared';
import { SkillGrantDialog } from './SkillGrantDialog';

/**
 * The grant picker.
 *
 * Granting writes to *other* records — the skill's id goes into each chosen agent's `skillIds`, which
 * is what the runner reads — so the dialog has to hand back the chosen agents, not ids. An agent that
 * already holds the skill is labelled rather than offered, and Grant stays disabled until something is
 * chosen, because "grant to 0" is a no-op that looks like a success.
 */
function agent(id: string, name: string, skillIds: string[] = []): Agent {
  return { id, name, skillIds } as Agent;
}

function setup(overrides: Partial<Parameters<typeof SkillGrantDialog>[0]> = {}) {
  const onCancel = vi.fn();
  const onGrant = vi.fn();
  render(
    <SkillGrantDialog
      skillName="Summarise"
      skillId="s1"
      agents={[agent('a1', 'Researcher'), agent('a2', 'Writer', ['s1'])]}
      onCancel={onCancel}
      onGrant={onGrant}
      {...overrides}
    />,
  );
  return { onCancel, onGrant };
}

describe('SkillGrantDialog', () => {
  it('names the skill and explains what granting does', () => {
    setup();

    expect(screen.getByText('Grant Summarise')).toBeTruthy();
    expect(screen.getByText(/Adds the skill to each agent’s tool set/)).toBeTruthy();
  });

  it('marks an agent that already holds the skill', () => {
    setup();

    expect(screen.getByText('already has it')).toBeTruthy();
  });

  it('says so when there is nobody to grant it to', () => {
    setup({ agents: [] });

    expect(screen.getByText('No agents to grant it to yet.')).toBeTruthy();
  });

  it('keeps Grant disabled until an agent is chosen', () => {
    const { onGrant } = setup();
    const grant = screen.getByText('Grant to');

    fireEvent.click(grant);
    expect(onGrant).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole('checkbox')[0]!);
    expect(screen.getByText('Grant to 1')).toBeTruthy();
    fireEvent.click(screen.getByText('Grant to 1'));

    expect(onGrant).toHaveBeenCalledWith([agent('a1', 'Researcher')]);
  });

  it('drops an agent again when it is unticked', () => {
    const { onGrant } = setup();

    fireEvent.click(screen.getAllByRole('checkbox')[0]!);
    fireEvent.click(screen.getAllByRole('checkbox')[0]!);
    fireEvent.click(screen.getByText('Grant to'));

    expect(onGrant).not.toHaveBeenCalled();
  });

  it('cancels without granting', () => {
    const { onCancel, onGrant } = setup();

    fireEvent.click(screen.getByText('Cancel'));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onGrant).not.toHaveBeenCalled();
  });

  it('cannot claim an agent already holds a skill when several are selected', () => {
    setup({ skillId: undefined });

    expect(screen.queryByText('already has it')).toBeNull();
  });
});
