import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DEFAULT_MEMORY_CONFIG, DEFAULT_TEXT_PARAMS } from '@lofiaistudio/shared';
import type { TextTemplate } from '../types';
import { TextTemplatesTab } from './TextTemplatesTab';

const { chat } = vi.hoisted(() => ({
  chat: {
    templates: [] as TextTemplate[],
    applyTemplate: vi.fn(),
    updateTemplate: vi.fn(),
    deleteTemplate: vi.fn(),
  },
}));

vi.mock('@/stores/chatStore', () => ({
  useChatStore: (selector: (state: typeof chat) => unknown) => selector(chat),
}));

const pushToast = vi.fn();
vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: (selector: (state: unknown) => unknown) => selector({ pushToast }),
}));

vi.mock('./TextTemplateSaveDialog', () => ({
  TextTemplateSaveDialog: ({ open }: { open: boolean }) => (open ? <div>SAVE_DIALOG</div> : null),
}));

function template(overrides: Partial<TextTemplate> = {}): TextTemplate {
  return {
    id: 't1',
    name: 'Qwythos',
    createdAt: new Date().toISOString(),
    provider: 'ollama',
    model: 'qwen3:4b',
    parameters: { ...DEFAULT_TEXT_PARAMS, temperature: 0.2 },
    systemPrompt: '',
    sttModel: null,
    ttsModel: null,
    sessionSummaryFormat: 'none',
    memory: { ...DEFAULT_MEMORY_CONFIG },
    ...overrides,
  };
}

describe('TextTemplatesTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chat.templates = [];
  });

  it('shows the empty state with no prompts', () => {
    render(<TextTemplatesTab onOpenChat={vi.fn()} />);

    expect(screen.getByText('No saved prompts')).toBeTruthy();
  });

  it('renders a card per template with a one-line summary', () => {
    chat.templates = [template()];
    render(<TextTemplatesTab onOpenChat={vi.fn()} />);

    expect(screen.getByText('Qwythos')).toBeTruthy();
    expect(screen.getByText(/ollama · qwen3:4b · temp 0.2/)).toBeTruthy();
  });

  it('applies a template and returns to chat', () => {
    const onOpenChat = vi.fn();
    const saved = template();
    chat.templates = [saved];
    render(<TextTemplatesTab onOpenChat={onOpenChat} />);

    fireEvent.click(screen.getByRole('button', { name: 'Use' }));

    expect(chat.applyTemplate).toHaveBeenCalledWith(saved);
    expect(pushToast).toHaveBeenCalledWith('Applied template "Qwythos"');
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it('deletes a template', () => {
    chat.templates = [template()];
    render(<TextTemplatesTab onOpenChat={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete Qwythos' }));

    expect(chat.deleteTemplate).toHaveBeenCalledWith('t1');
  });

  it('opens the save dialog from "New prompt"', () => {
    render(<TextTemplatesTab onOpenChat={vi.fn()} />);

    expect(screen.queryByText('SAVE_DIALOG')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /New prompt/ }));

    expect(screen.getByText('SAVE_DIALOG')).toBeTruthy();
  });

  it('edits a prompt name, description and system prompt in a dialog', () => {
    chat.templates = [template({ description: 'old description', systemPrompt: 'old prompt' })];
    render(<TextTemplatesTab onOpenChat={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit Qwythos' }));
    expect(screen.getByRole('dialog', { name: 'Edit prompt' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '  Renamed  ' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'new description' } });
    fireEvent.change(screen.getByLabelText('System prompt'), { target: { value: 'new prompt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save prompt' }));

    expect(chat.updateTemplate).toHaveBeenCalledWith('t1', {
      name: '  Renamed  ',
      description: 'new description',
      systemPrompt: 'new prompt',
    });
  });

  it('describes a template with nothing configured as default settings', () => {
    chat.templates = [
      template({
        provider: null,
        model: null,
        parameters: { ...DEFAULT_TEXT_PARAMS, temperature: undefined },
        memory: { ...DEFAULT_MEMORY_CONFIG, enabled: false },
      }),
    ];
    render(<TextTemplatesTab onOpenChat={vi.fn()} />);

    expect(screen.getByText('Default settings')).toBeTruthy();
  });
});
