import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { WorkflowRun } from '@lofiaistudio/shared';
import { axeViolations, describeViolations } from '@/test/axe';
import { ExecutionLog } from './ExecutionLog';

const RUN: WorkflowRun = {
  id: 'run-1',
  workflowId: 'wf-1',
  workflowName: 'Runtime Health Check',
  status: 'completed',
  trigger: 'manual',
  startedAt: '2026-01-05T10:00:00.000Z',
  completedAt: '2026-01-05T10:00:01.800Z',
  output: { n2: { ok: true } },
};

describe('ExecutionLog', () => {
  it('renders nothing while it is closed', () => {
    const { container } = render(<ExecutionLog open={false} lines={[]} run={null} onClose={vi.fn()} />);

    expect(container.firstChild).toBeNull();
  });

  it('says what to do when nothing has run yet', () => {
    render(<ExecutionLog open lines={[]} run={null} onClose={vi.fn()} />);

    expect(screen.getByTestId('execution-log').textContent).toBe('No executions yet. Press Execute workflow.');
  });

  it('shows the derived lines and the run status', () => {
    const lines = ['▶ Runtime Health Check · manual', '  ✓ Check Ollama health (Skill)', '■ completed in 1.8s'];
    render(<ExecutionLog open lines={lines} run={RUN} onClose={vi.fn()} />);

    expect(screen.getByTestId('execution-log').textContent).toContain('✓ Check Ollama health');
    expect(screen.getByText('success')).toBeTruthy();
  });

  it('states that the log is derived rather than a live tail', () => {
    render(<ExecutionLog open lines={['▶ x']} run={RUN} onClose={vi.fn()} />);

    expect(screen.getByText('Derived from the last run record — not a live tail.')).toBeTruthy();
  });

  it('closes through its button', () => {
    const onClose = vi.fn();
    render(<ExecutionLog open lines={[]} run={null} onClose={onClose} />);

    screen.getByRole('button', { name: 'Close executions' }).click();

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('has no accessibility violations', async () => {
    render(<ExecutionLog open lines={['▶ Runtime Health Check']} run={RUN} onClose={vi.fn()} />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
