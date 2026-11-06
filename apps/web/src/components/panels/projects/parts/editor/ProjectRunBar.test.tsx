import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Project, ProjectStatusReport } from '@lofiaistudio/shared';
import { ProjectRunBar } from './ProjectRunBar';

/**
 * The run bar.
 *
 * Three things are pinned, and they are the three ways this bar could lie: it could show a coverage figure
 * that overstates what is measured, it could offer a Run that starts nothing, or it could turn a refusal
 * into a success. The server's own refusals are the interesting case — an empty success is the outcome this
 * control must never produce.
 */
const h = vi.hoisted(() => ({ runProjectStack: vi.fn() }));

vi.mock('@/lib/queries/projects', () => ({
  runProjectStack: h.runProjectStack,
}));

const project: Project = {
  id: 'project-test',
  name: 'Test project',
  description: '',
  status: 'active',
  nodes: [],
  edges: [],
  members: [],
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
};

const status: ProjectStatusReport = {
  projectId: 'project-test',
  checkedAt: '2026-11-05T10:00:00.000Z',
  git: {
    root: 'C:/repo',
    branch: 'main',
    dirty: true,
    changedFiles: 3,
    ahead: 1,
    behind: 0,
    checkedAt: '2026-11-05T10:00:00.000Z',
  },
  nodes: [
    {
      nodeId: 'a',
      type: 'repo',
      label: 'Repo',
      state: 'attention',
      measured: true,
      detail: 'main, 3 changed',
    },
    { nodeId: 'b', type: 'database', label: 'DB', state: 'declared', measured: false, detail: 'Declared.' },
    { nodeId: 'c', type: 'service', label: 'Web', state: 'declared', measured: false, detail: 'Declared.' },
  ],
};

describe('ProjectRunBar', () => {
  it('shows the checkout, the coverage of the reading and the declared remainder', () => {
    render(<ProjectRunBar project={project} status={status} environment="dev" />);

    expect(screen.getByText('main')).toBeTruthy();
    expect(screen.getByText('3 changed')).toBeTruthy();
    expect(screen.getByText(/1 ahead, 0 behind/)).toBeTruthy();
    // 1 of 3 measured — the number that stops a canvas of dots reading as a canvas of green.
    const coverage = screen.getByTestId('project-run-bar-coverage').textContent ?? '';
    expect(coverage).toContain('1');
    expect(coverage).toContain('of 3');
    expect(coverage).toContain('2 declared');
  });

  it('says there is no checkout to read rather than showing an empty branch', () => {
    render(<ProjectRunBar project={project} status={{ ...status, git: undefined }} environment="dev" />);

    expect(screen.getByText('No checkout to read')).toBeTruthy();
  });

  it('will not run without an environment chosen', () => {
    render(<ProjectRunBar project={project} status={status} environment="all" />);

    // All is a *view* filter, not an environment: the button says what to do instead of pretending.
    const button = screen.getByRole('button', { name: /Run stack/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toContain('Pick an environment');
  });

  it('reports what was started and what was skipped', async () => {
    h.runProjectStack.mockResolvedValueOnce({
      environment: 'dev',
      started: [{ service: 'comfyui' }],
      skipped: [{ nodeId: 'c', label: 'Web', reason: 'Names no supervised runtime service.' }],
    });
    render(<ProjectRunBar project={project} status={status} environment="dev" />);

    fireEvent.click(screen.getByRole('button', { name: /Run stack/ }));

    await waitFor(() => expect(h.runProjectStack).toHaveBeenCalledWith('project-test', 'dev'));
    const result = await screen.findByTestId('project-run-bar-result');
    expect(result.textContent).toContain('comfyui');
    expect(result.textContent).toContain('1 node skipped');
  });

  it('prints the server’s refusal instead of a success', async () => {
    h.runProjectStack.mockRejectedValueOnce(
      new Error('Nothing in the dev environment names a runtime Studio can start.'),
    );
    render(<ProjectRunBar project={project} status={status} environment="dev" />);

    fireEvent.click(screen.getByRole('button', { name: /Run stack/ }));

    const error = await screen.findByTestId('project-run-bar-error');
    expect(error.textContent).toContain('names a runtime Studio can start');
    expect(screen.queryByTestId('project-run-bar-result')).toBeNull();
  });
});
