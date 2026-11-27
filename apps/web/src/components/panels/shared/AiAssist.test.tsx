import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AiAssist } from './AiAssist';
import { axeViolations, describeViolations } from '@/test/axe';

const h = vi.hoisted(() => ({
  completeText: vi.fn(),
  pushToast: vi.fn(),
  model: { text: 'test-model' as string | null },
}));

vi.mock('@/lib/services/textService', () => ({ completeText: h.completeText }));
vi.mock('@/stores', () => ({
  useModelStore: (selector: (state: unknown) => unknown) =>
    selector({ selectedModel: h.model, selectedProvider: { text: 'ollama' } }),
}));
vi.mock('@/stores/chatStore', () => ({
  useChatStore: (selector: (state: unknown) => unknown) => selector({ parameters: { temperature: 0.7 } }),
}));
vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: (selector: (state: unknown) => unknown) => selector({ pushToast: h.pushToast }),
}));

function mount(value = 'Existing text') {
  const onChange = vi.fn();
  render(<AiAssist value={value} onChange={onChange} context="a task description" />);
  return { onChange };
}

describe('AiAssist', () => {
  beforeEach(() => {
    h.completeText.mockReset();
    h.pushToast.mockClear();
    h.model = { text: 'test-model' };
  });

  it('offers the preset options and applies the model reply', async () => {
    h.completeText.mockResolvedValue('A clearer task description');
    const { onChange } = mount();

    fireEvent.click(screen.getByRole('button', { name: /AI Assist/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Improve writing' }));

    await waitFor(() => expect(onChange).toHaveBeenCalledWith('A clearer task description'));
    expect(h.completeText).toHaveBeenCalledWith(
      expect.objectContaining({
        modelId: 'test-model',
        provider: 'ollama',
        prompt: expect.stringContaining('a task description'),
      }),
    );
    expect(h.pushToast).toHaveBeenCalledWith('AI draft applied');
  });

  it('accepts a custom instruction', async () => {
    h.completeText.mockResolvedValue('Custom reply');
    const { onChange } = mount();

    fireEvent.click(screen.getByRole('button', { name: /AI Assist/ }));
    fireEvent.change(screen.getByPlaceholderText(/Turn these notes/), {
      target: { value: 'Make it a checklist' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));

    await waitFor(() => expect(onChange).toHaveBeenCalledWith('Custom reply'));
    expect(h.completeText.mock.calls[0]?.[0].prompt).toContain('Make it a checklist');
  });

  it('explains that a text model is required instead of failing', async () => {
    h.model = { text: null };
    mount();

    fireEvent.click(screen.getByRole('button', { name: /AI Assist/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Improve writing' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Choose a text model');
    expect(h.completeText).not.toHaveBeenCalled();
  });

  it('has no accessibility violations with the options open', async () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: /AI Assist/ }));
    await screen.findByRole('button', { name: 'Improve writing' });

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
