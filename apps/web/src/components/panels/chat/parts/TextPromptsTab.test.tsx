import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TextPromptsTab } from './TextPromptsTab';
import type { ChatPromptTemplate } from '../types';

const { chat, pushToast } = vi.hoisted(() => ({
  chat: {
    promptTemplates: [] as ChatPromptTemplate[],
    addTemplate: vi.fn(),
    deletePromptTemplate: vi.fn(),
    setInput: vi.fn(),
  },
  pushToast: vi.fn(),
}));

vi.mock('@/stores/chatStore', () => ({
  useChatStore: (selector: (state: typeof chat) => unknown) => selector(chat),
}));
vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: (selector: (state: { pushToast: typeof pushToast }) => unknown) => selector({ pushToast }),
}));

function prompt(overrides: Partial<ChatPromptTemplate> = {}): ChatPromptTemplate {
  return {
    id: 'p1',
    name: 'Summarize',
    prompt: 'Summarize the following text.',
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('TextPromptsTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chat.promptTemplates = [];
  });

  it('shows the prompt library empty state', () => {
    render(<TextPromptsTab onOpenChat={vi.fn()} />);

    expect(screen.getByText('No saved prompts')).toBeTruthy();
  });

  it('writes a saved prompt into the composer and returns to chat', () => {
    const onOpenChat = vi.fn();
    chat.promptTemplates = [prompt()];
    render(<TextPromptsTab onOpenChat={onOpenChat} />);

    fireEvent.click(screen.getByRole('button', { name: 'Use prompt' }));

    expect(chat.setInput).toHaveBeenCalledWith('Summarize the following text.');
    expect(pushToast).toHaveBeenCalledWith('Inserted prompt "Summarize"');
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it('deletes a saved prompt', () => {
    chat.promptTemplates = [prompt()];
    render(<TextPromptsTab onOpenChat={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete prompt Summarize' }));

    expect(chat.deletePromptTemplate).toHaveBeenCalledWith('p1');
  });

  it('adds a prompt through the shared save dialog', () => {
    render(<TextPromptsTab onOpenChat={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Prompt' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Explain code' } });
    fireEvent.change(screen.getByLabelText('Prompt'), { target: { value: 'Explain this code.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save prompt' }));

    expect(chat.addTemplate).toHaveBeenCalledWith({ name: 'Explain code', prompt: 'Explain this code.' });
  });
});
