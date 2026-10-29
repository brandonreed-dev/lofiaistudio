import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Skill } from '@lofiaistudio/shared';
import { SkillTestTab } from './SkillTestTab';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * The Test tab.
 *
 * The form is built from the same schema the server uses to describe the skill to an agent, so what is
 * tested here is what an agent would call. The output is the server's own answer — and an internal
 * skill says it has no executor rather than pretending it ran, which is the difference between "it
 * worked" and "nothing happened".
 */
const api = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ api }));

function skill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: 's1',
    name: 'Summarise',
    category: 'Text',
    description: '',
    cost: 'Free',
    enabled: true,
    executionType: 'http',
    configSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'What to summarise' },
        words: { type: 'number' },
      },
      required: ['text'],
    },
    runInputDefaults: { words: 100 },
    ...overrides,
  } as Skill;
}

function setup(overrides: Partial<Skill> = {}) {
  const pushToast = vi.fn();
  useOrchestrationStore.setState({ pushToast });
  render(<SkillTestTab skill={skill(overrides)} />);
  return { pushToast };
}

beforeEach(() => {
  api.mockReset();
});

describe('SkillTestTab', () => {
  it('builds the form from the declared schema, marking what is required', () => {
    setup();

    expect(screen.getByText('text *')).toBeTruthy();
    expect(screen.getByText('words')).toBeTruthy();
    expect(screen.getByText('What to summarise')).toBeTruthy();
    // The default arrives filled in, because the endpoint would have used it too.
    expect((screen.getByPlaceholderText('number') as HTMLInputElement).value).toBe('100');
  });

  it('says a skill needs no inputs rather than showing an empty form', () => {
    setup({ configSchema: undefined, runInputDefaults: undefined });

    expect(screen.getByText(/This skill declares no inputs/)).toBeTruthy();
  });

  it('posts the typed inputs and shows the server\u2019s answer', async () => {
    api.mockResolvedValue({ kind: 'http', status: 200, result: { summary: 'a fox' } });
    setup();

    fireEvent.change(screen.getByPlaceholderText('string'), { target: { value: 'a long document' } });
    fireEvent.click(screen.getByText('▶ Run skill'));

    await waitFor(() => expect(screen.getByText(/"summary": "a fox"/)).toBeTruthy());
    expect(api).toHaveBeenCalledWith('/api/skills/s1/execute', {
      method: 'POST',
      body: JSON.stringify({ input: { text: 'a long document', words: 100 } }),
    });
    // The session list records what happened, in the server's terms.
    expect(screen.getByText('HTTP 200')).toBeTruthy();
  });

  it('calls a non-2xx answer a failure, even though the request worked', async () => {
    api.mockResolvedValue({ kind: 'http', status: 500, result: 'boom' });
    setup();

    fireEvent.click(screen.getByText('▶ Run skill'));

    await waitFor(() => expect(screen.getByText('HTTP 500')).toBeTruthy());
    expect(screen.getByText('failed')).toBeTruthy();
  });

  it('reports an internal skill as skipped rather than as a success', async () => {
    api.mockResolvedValue({ kind: 'internal', note: 'No executor in this build' });
    setup();

    fireEvent.click(screen.getByText('▶ Run skill'));

    await waitFor(() => expect(screen.getByText('No executor in this build')).toBeTruthy());
    expect(screen.getByText('no executor — recorded as skipped')).toBeTruthy();
  });

  it('names the workflow a workflow skill triggered', async () => {
    api.mockResolvedValue({ kind: 'workflow', run: { workflowName: 'Nightly export', status: 'running' } });
    setup();

    fireEvent.click(screen.getByText('▶ Run skill'));

    await waitFor(() => expect(screen.getByText('triggered Nightly export (running)')).toBeTruthy());
  });

  it('reports a failed request in the output, the list, and a toast', async () => {
    const { pushToast } = setup();
    api.mockRejectedValue(new Error('skill is disabled on the server'));

    fireEvent.click(screen.getByText('▶ Run skill'));

    await waitFor(() => expect(pushToast).toHaveBeenCalledWith('skill is disabled on the server'));
    // Twice: once as the output, once in the session list.
    expect(screen.getAllByText('skill is disabled on the server')).toHaveLength(2);
  });

  it('refuses to run a disabled skill, and says why', () => {
    setup({ enabled: false });

    expect((screen.getByText('▶ Run skill') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('This skill is disabled — enable it before testing.')).toBeTruthy();
  });

  it('says nothing has been run in this session yet', () => {
    setup();

    expect(screen.getByText(/Nothing yet\. Runs are recorded on the server either way/)).toBeTruthy();
  });
});
