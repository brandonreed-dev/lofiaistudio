import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Skill } from '@lofiaistudio/shared';
import { SkillGrid } from './SkillGrid';
import type { SkillActions } from '../../hooks/useSkillActions';
import type { SkillEntry } from '../../types';

/**
 * The skills grid.
 *
 * The same data as the table, laid out for a narrow window. The rule that matters is the nesting one:
 * the **name is the button**, and the star and the `⋯` menu are its siblings — no control inside
 * another, which is why the card itself is not a click target.
 */
function skill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: 's1',
    name: 'Summarise',
    category: 'Text',
    description: 'Condenses a document',
    cost: 'Free',
    enabled: true,
    executionType: 'internal',
    ...overrides,
  } as Skill;
}

function entry(overrides: Partial<SkillEntry> = {}): SkillEntry {
  return {
    skill: skill(),
    stats: {
      runs: 12,
      completed: 10,
      failed: 2,
      skipped: 0,
      successRate: 83.3,
      avgDurationMs: 2400,
      measuredDurations: 12,
      series: [1, 2, 3],
    },
    associations: { agents: 1, agentNames: ['Researcher'], workflows: 2, workflowNames: ['Nightly'], total: 3 },
    availability: { unavailable: false, reason: 'Ollama is answering' },
    editedSinceVersion: false,
    isStarred: false,
    ...overrides,
  } as SkillEntry;
}

function actions(): SkillActions {
  return {
    run: vi.fn(),
    setEnabled: vi.fn(),
    duplicate: vi.fn(),
    remove: vi.fn(),
    exportSkill: vi.fn(),
    importFiles: vi.fn(),
    importJson: vi.fn(),
    grantToAgents: vi.fn(),
    open: vi.fn(),
    openServers: vi.fn(),
  } as unknown as SkillActions;
}

function setup(entries: SkillEntry[], onToggleStar = vi.fn()) {
  const a = actions();
  const view = render(<SkillGrid entries={entries} actions={a} onToggleStar={onToggleStar} />);
  return { actions: a, onToggleStar, ...view };
}

describe('SkillGrid', () => {
  it('renders a card per skill', () => {
    setup([entry(), entry({ skill: skill({ id: 's2', name: 'Extract' }) })]);

    expect(screen.getByText('Summarise')).toBeTruthy();
    expect(screen.getByText('Extract')).toBeTruthy();
  });

  it('opens the overview from the name, since the card is not a click target', () => {
    const { actions: a, onToggleStar } = setup([entry()]);

    fireEvent.click(screen.getByText('Summarise'));

    expect(a.open).toHaveBeenCalledWith(skill(), 'overview');
    expect(onToggleStar).not.toHaveBeenCalled();
  });

  it('toggles the star by id and says which way it will go', () => {
    const onToggleStar = vi.fn();
    const { unmount } = setup([entry()], onToggleStar);

    const unstarred = screen.getByLabelText('Star Summarise');
    expect(unstarred.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(unstarred);
    expect(onToggleStar).toHaveBeenCalledWith('s1');
    unmount();

    setup([entry({ isStarred: true })]);
    expect(screen.getByLabelText('Unstar Summarise').getAttribute('aria-pressed')).toBe('true');
  });

  it('shows the description, and hides the line when there is none', () => {
    const withText = setup([entry()]);
    expect(screen.getByText('Condenses a document')).toBeTruthy();
    withText.unmount();

    setup([entry({ skill: skill({ description: '' }) })]);
    expect(screen.queryByText('Condenses a document')).toBeNull();
  });

  it('counts runs and links, and dates the latency', () => {
    setup([entry()]);

    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText('2.4s')).toBeTruthy();
    expect(screen.getByText('83%')).toBeTruthy();
  });

  it('shows a dash rather than a zero for a skill nothing has measured', () => {
    setup([
      entry({
        stats: {
          runs: 0,
          completed: 0,
          failed: 0,
          skipped: 0,
          successRate: null,
          avgDurationMs: null,
          measuredDurations: 0,
          series: [],
        },
      }),
    ]);

    expect(screen.getAllByText('—').length).toBe(2);
  });

  it('fades a disabled skill so the card cannot look live', () => {
    const { container } = setup([entry({ skill: skill({ enabled: false }) })]);

    expect(container.querySelector('.opacity-60')).toBeTruthy();
  });
});
