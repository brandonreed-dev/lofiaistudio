import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Skill } from '@lofiaistudio/shared';
import { SkillOverviewTab } from './SkillOverviewTab';
import type { SkillEntry } from '../../types';

/**
 * The Overview tab.
 *
 * Every figure is a measurement, so an unrun skill shows `—` and a caption rather than a zero — the
 * difference between "nothing happened" and "nothing failed" matters on a page about reliability. The
 * `Used by` list is derived from the agents and workflows that really reference the skill.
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
      runs: 3,
      completed: 2,
      failed: 1,
      skipped: 0,
      successRate: 200 / 3,
      avgDurationMs: 1500,
      measuredDurations: 2,
      series: [0, 1, 0, 2, 0, 0, 0],
    },
    associations: { agents: 1, agentNames: ['Researcher'], workflows: 1, workflowNames: ['Nightly'], total: 2 },
    availability: { unavailable: false, reason: 'Ollama is answering' },
    editedSinceVersion: false,
    isStarred: false,
    ...overrides,
  } as SkillEntry;
}

function setup(props: { entry?: SkillEntry | undefined; skill?: Skill; busy?: boolean } = {}) {
  const onRun = vi.fn();
  const onOpenServers = vi.fn();
  render(
    <SkillOverviewTab
      skill={props.skill ?? skill()}
      entry={'entry' in props ? props.entry : entry()}
      onRun={onRun}
      onOpenServers={onOpenServers}
      busy={props.busy ?? false}
    />,
  );
  return { onRun, onOpenServers };
}

describe('SkillOverviewTab', () => {
  it('shows dashes, not zeros, for a skill that has not run', () => {
    setup({ entry: undefined });

    expect(screen.getAllByText('—')).toHaveLength(3);
    expect(screen.getByText('nothing finished yet')).toBeTruthy();
    expect(screen.getByText('not measured')).toBeTruthy();
    // No entry means no sparkline block at all.
    expect(screen.queryByText('Runs per day · last 7 days')).toBeNull();
  });

  it('reports the measured numbers with the caveat behind each', () => {
    setup();

    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText('66.7%')).toBeTruthy();
    expect(screen.getByText('2 of 3 finished')).toBeTruthy();
    expect(screen.getByText('1.5s')).toBeTruthy();
    expect(screen.getByText('measured 2 of 3')).toBeTruthy();
    expect(screen.getByText('Runs per day · last 7 days')).toBeTruthy();
  });

  it('lists the agents and workflows that reference it', () => {
    setup();

    expect(screen.getByText('🤖 Researcher')).toBeTruthy();
    expect(screen.getByText('🔀 Nightly')).toBeTruthy();
  });

  it('says nothing references it when nothing does', () => {
    setup({
      entry: entry({
        associations: { agents: 0, agentNames: [], workflows: 0, workflowNames: [], total: 0 },
      }),
    });

    expect(screen.getByText(/Nothing references this skill yet/)).toBeTruthy();
  });

  it('explains an unavailable runtime and offers the servers panel when one is required', () => {
    const { onOpenServers } = setup({
      entry: entry({ availability: { unavailable: true, reason: 'ComfyUI is not answering', requires: 'comfyui' } }),
    });

    expect(screen.getByText('unavailable')).toBeTruthy();
    expect(screen.getByText('ComfyUI is not answering')).toBeTruthy();

    fireEvent.click(screen.getByText('Open Servers'));
    expect(onOpenServers).toHaveBeenCalledTimes(1);
  });

  it('hides the servers shortcut when the skill declares no runtime requirement', () => {
    setup({ entry: entry({ availability: { unavailable: true, reason: 'no key configured' } }) });

    expect(screen.queryByText('Open Servers')).toBeNull();
  });

  it('falls back to No description yet', () => {
    setup({ skill: skill({ description: '' }), entry: entry({ skill: skill({ description: '' }) }) });

    expect(screen.getByText('No description yet.')).toBeTruthy();
  });

  it('declares its cost note as declared, not measured', () => {
    setup({ skill: skill({ cost: 'Paid API' }), entry: entry({ skill: skill({ cost: 'Paid API' }) }) });

    expect(screen.getByText(/Declared cost note:/)).toBeTruthy();
  });

  it('runs the skill, and refuses to while busy or disabled', () => {
    const running = setup();
    fireEvent.click(screen.getByText('Test run'));
    expect(running.onRun).toHaveBeenCalledTimes(1);
  });

  it('disables Test run while a run is in flight', () => {
    setup({ busy: true });

    expect((screen.getByText('Test run') as HTMLButtonElement).disabled).toBe(true);
  });

  it('disables Test run for a disabled skill', () => {
    setup({ skill: skill({ enabled: false }), entry: entry({ skill: skill({ enabled: false }) }) });

    expect((screen.getByText('Test run') as HTMLButtonElement).disabled).toBe(true);
  });
});
