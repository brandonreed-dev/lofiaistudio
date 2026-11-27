import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { Agent } from '@lofiaistudio/shared';
import { ChatInput } from './ChatInput';
import { axeViolations, describeViolations } from '@/test/axe';

vi.mock('./VoiceInput', () => ({
  VoiceInput: ({ onTranscription, disabled }: { onTranscription: (text: string) => void; disabled?: boolean }) => (
    <button onClick={() => onTranscription('spoken words')} disabled={disabled}>
      voice-stub
    </button>
  ),
}));

function agent(overrides: Partial<Agent> = {}): Agent {
  return {
    id: 'a1',
    name: 'Alpha',
    role: 'writer',
    model: 'gemma3',
    systemPrompt: '',
    status: 'idle',
    project: '',
    avatar: 'A',
    colorA: '#111111',
    colorB: '#222222',
    skillIds: [],
    workflowIds: [],
    runCount: 0,
    capabilities: {
      skillRead: true,
      skillCreate: false,
      skillUpdate: false,
      skillDelete: false,
      projectRead: true,
      projectWrite: false,
    },
    ...overrides,
  };
}

const AGENTS = [agent(), agent({ id: 'a2', name: 'Beta', role: 'reviewer', avatar: 'B' })];

function textarea(): HTMLTextAreaElement {
  return screen.getByRole('textbox') as HTMLTextAreaElement;
}

function sendButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: /^(Send|Stop generating)$/ }) as HTMLButtonElement;
}

function fileInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) throw new Error('No file input found');
  return input;
}

describe('ChatInput', () => {
  it('renders the placeholder and the current value', () => {
    render(<ChatInput value="draft" onChange={() => {}} onSubmit={() => {}} isGenerating={false} />);

    expect(textarea().value).toBe('draft');
    expect(textarea().placeholder).toBe('Type a message...');
  });

  it('accepts a custom placeholder', () => {
    render(
      <ChatInput value="" onChange={() => {}} onSubmit={() => {}} isGenerating={false} placeholder="Ask anything" />,
    );

    expect(screen.getByPlaceholderText('Ask anything')).toBeTruthy();
  });

  it('reports typing', () => {
    const onChange = vi.fn();
    render(<ChatInput value="" onChange={onChange} onSubmit={() => {}} isGenerating={false} />);

    fireEvent.change(textarea(), { target: { value: 'hi' } });

    expect(onChange).toHaveBeenCalledWith('hi');
  });

  it('opens the mention list from the @ button', () => {
    const onChange = vi.fn();
    render(<ChatInput value="hey" onChange={onChange} onSubmit={() => {}} isGenerating={false} agents={AGENTS} />);

    fireEvent.click(screen.getByRole('button', { name: 'Mention an agent' }));

    expect(onChange).toHaveBeenCalledWith('hey@');
    expect(screen.getByRole('listbox')).toBeTruthy();
  });

  it('renders the prompts button only when a handler is given', () => {
    const { rerender } = render(<ChatInput value="" onChange={() => {}} onSubmit={() => {}} isGenerating={false} />);
    expect(screen.queryByRole('button', { name: /Prompts/ })).toBeNull();

    const onOpenTemplates = vi.fn();
    rerender(
      <ChatInput
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
        isGenerating={false}
        onOpenTemplates={onOpenTemplates}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Prompts/ }));

    expect(onOpenTemplates).toHaveBeenCalledTimes(1);
  });

  it('shows the selected knowledge count and opens the picker', () => {
    const onOpenRag = vi.fn();
    render(
      <ChatInput
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
        isGenerating={false}
        ragCount={2}
        onOpenRag={onOpenRag}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Knowledge 2' }));

    expect(onOpenRag).toHaveBeenCalledTimes(1);
  });

  it('toggles plan mode and reports it pressed', () => {
    const onTogglePlanMode = vi.fn();
    const { rerender } = render(
      <ChatInput
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
        isGenerating={false}
        planMode={false}
        onTogglePlanMode={onTogglePlanMode}
      />,
    );

    const plan = screen.getByRole('button', { name: 'Plan' });
    expect(plan.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(plan);
    expect(onTogglePlanMode).toHaveBeenCalledTimes(1);

    rerender(
      <ChatInput
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
        isGenerating={false}
        planMode
        onTogglePlanMode={onTogglePlanMode}
      />,
    );
    expect(screen.getByRole('button', { name: 'Plan' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('toggles choices mode and reports it pressed', () => {
    const onToggleChoices = vi.fn();
    const { rerender } = render(
      <ChatInput
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
        isGenerating={false}
        allowChoices={false}
        onToggleChoices={onToggleChoices}
      />,
    );

    const choices = screen.getByRole('button', { name: 'Choices' });
    expect(choices.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(choices);
    expect(onToggleChoices).toHaveBeenCalledTimes(1);

    rerender(
      <ChatInput
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
        isGenerating={false}
        allowChoices
        onToggleChoices={onToggleChoices}
      />,
    );
    expect(screen.getByRole('button', { name: 'Choices' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('hides the choices toggle unless the surface provides one', () => {
    render(<ChatInput value="" onChange={() => {}} onSubmit={() => {}} isGenerating={false} />);

    expect(screen.queryByRole('button', { name: 'Choices' })).toBeNull();
  });

  it('submits on Enter but not on Shift+Enter', () => {
    const onSubmit = vi.fn();
    render(<ChatInput value="hi" onChange={() => {}} onSubmit={onSubmit} isGenerating={false} />);

    fireEvent.keyDown(textarea(), { key: 'Enter', shiftKey: true });
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.keyDown(textarea(), { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('disables send until there is something to send', () => {
    const { unmount } = render(<ChatInput value="" onChange={() => {}} onSubmit={() => {}} isGenerating={false} />);
    expect(sendButton().disabled).toBe(true);
    unmount();

    render(<ChatInput value="  " onChange={() => {}} onSubmit={() => {}} isGenerating={false} />);
    expect(sendButton().disabled).toBe(true);
  });

  it('keeps the send button live while generating so it can stop the stream', () => {
    render(<ChatInput value="hi" onChange={() => {}} onSubmit={() => {}} isGenerating />);

    expect(sendButton().disabled).toBe(false);
    expect(sendButton().title).toBe('Stop generating');
  });

  it('locks the textarea when disabled', () => {
    render(<ChatInput value="" onChange={() => {}} onSubmit={() => {}} isGenerating={false} disabled />);

    expect(textarea().disabled).toBe(true);
    expect(sendButton().disabled).toBe(true);
  });

  it('opens the mention list on @ and filters as the query is typed', () => {
    render(<ChatInput value="" onChange={() => {}} onSubmit={() => {}} isGenerating={false} agents={AGENTS} />);

    fireEvent.keyDown(textarea(), { key: '@' });
    expect(screen.getByText('Alpha')).toBeTruthy();
    expect(screen.getByText('Beta')).toBeTruthy();

    fireEvent.change(textarea(), { target: { value: '@Bet' } });
    expect(screen.queryByText('Alpha')).toBeNull();
    expect(screen.getByText('Beta')).toBeTruthy();
  });

  it('does not open the mention list without agents', () => {
    render(<ChatInput value="" onChange={() => {}} onSubmit={() => {}} isGenerating={false} />);

    fireEvent.keyDown(textarea(), { key: '@' });

    expect(screen.queryByText('Alpha')).toBeNull();
  });

  it('does not submit on Enter while the mention list is open', () => {
    const onSubmit = vi.fn();
    render(<ChatInput value="" onChange={() => {}} onSubmit={onSubmit} isGenerating={false} agents={AGENTS} />);

    fireEvent.keyDown(textarea(), { key: '@' });
    fireEvent.keyDown(textarea(), { key: 'Enter' });

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('inserts the picked agent and reports the mention', () => {
    const onChange = vi.fn();
    const onAgentMention = vi.fn();
    render(
      <ChatInput
        value="@"
        onChange={onChange}
        onSubmit={() => {}}
        isGenerating={false}
        agents={AGENTS}
        onAgentMention={onAgentMention}
      />,
    );

    // The insertion replaces the `@query` before the caret, so the caret has to
    // be placed after the '@' — jsdom leaves selectionStart at 0 otherwise.
    const el = textarea();
    el.setSelectionRange(1, 1);
    fireEvent.keyDown(el, { key: '@' });
    fireEvent.click(screen.getByText('Alpha'));

    expect(onChange).toHaveBeenCalledWith('@Alpha ');
    expect(onAgentMention).toHaveBeenCalledWith(AGENTS[0]);
  });

  it('moves the mention highlight with the arrow keys', () => {
    render(<ChatInput value="" onChange={() => {}} onSubmit={() => {}} isGenerating={false} agents={AGENTS} />);
    fireEvent.keyDown(textarea(), { key: '@' });

    const rows = [screen.getByText('Alpha'), screen.getByText('Beta')].map((el) => el.parentElement?.parentElement);
    expect(rows[0]!.className).toContain('bg-[var(--bg-4)]');

    fireEvent.keyDown(textarea(), { key: 'ArrowDown' });

    expect(rows[1]!.className).toContain('bg-[var(--bg-4)]');
    expect(rows[0]!.className).not.toContain('bg-[var(--bg-4)]');
  });

  it('closes the popovers on Escape', () => {
    render(<ChatInput value="" onChange={() => {}} onSubmit={() => {}} isGenerating={false} agents={AGENTS} />);
    fireEvent.keyDown(textarea(), { key: '@' });
    expect(screen.getByText('Alpha')).toBeTruthy();

    fireEvent.keyDown(textarea(), { key: 'Escape' });

    expect(screen.queryByText('Alpha')).toBeNull();
  });

  it('offers slash commands only on an empty input', () => {
    const { unmount } = render(<ChatInput value="" onChange={() => {}} onSubmit={() => {}} isGenerating={false} />);
    fireEvent.keyDown(textarea(), { key: '/' });
    expect(screen.getByText('/clear')).toBeTruthy();
    unmount();

    render(<ChatInput value="text" onChange={() => {}} onSubmit={() => {}} isGenerating={false} />);
    fireEvent.keyDown(textarea(), { key: '/' });
    expect(screen.queryByText('/clear')).toBeNull();
  });

  it('runs /clear', () => {
    const onChange = vi.fn();
    const onClearConversation = vi.fn();
    render(
      <ChatInput
        value=""
        onChange={onChange}
        onSubmit={() => {}}
        onClearConversation={onClearConversation}
        isGenerating={false}
      />,
    );

    fireEvent.keyDown(textarea(), { key: '/' });
    fireEvent.click(screen.getByText('/clear'));

    expect(onChange).toHaveBeenCalledWith('');
    expect(onClearConversation).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('/clear')).toBeNull();
  });

  it('lists /summarize only when the surface supplies a handler', () => {
    const { rerender } = render(
      <ChatInput value="" onChange={vi.fn()} onSubmit={vi.fn()} onClearConversation={vi.fn()} />,
    );
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '/' } });
    // The popover's rule: a command renders only where it does something.
    expect(screen.queryByText('/summarize')).toBeNull();

    rerender(
      <ChatInput value="/" onChange={vi.fn()} onSubmit={vi.fn()} onClearConversation={vi.fn()} onSummarize={vi.fn()} />,
    );
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '/' } });

    expect(screen.getByText('/summarize')).toBeTruthy();
  });

  it('runs /summarize', () => {
    const onChange = vi.fn();
    const onSummarize = vi.fn();

    render(<ChatInput value="" onChange={onChange} onSubmit={vi.fn()} onSummarize={onSummarize} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '/' } });
    fireEvent.click(screen.getByText('/summarize'));

    expect(onSummarize).toHaveBeenCalledTimes(1);
  });

  it('runs the highlighted command on Enter', () => {
    const onClearConversation = vi.fn();
    render(
      <ChatInput
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
        onClearConversation={onClearConversation}
        isGenerating={false}
      />,
    );

    fireEvent.keyDown(textarea(), { key: '/' });
    fireEvent.keyDown(textarea(), { key: 'Enter' });

    expect(onClearConversation).toHaveBeenCalledTimes(1);
  });

  it('passes attached files up', () => {
    const onFileUpload = vi.fn();
    const { container } = render(
      <ChatInput value="" onChange={() => {}} onSubmit={() => {}} isGenerating={false} onFileUpload={onFileUpload} />,
    );
    const files = [new File(['a'], 'a.txt', { type: 'text/plain' })];

    fireEvent.change(fileInput(container), { target: { files } });

    expect(onFileUpload).toHaveBeenCalledTimes(1);
  });

  it('disables the attach control when the input is disabled', () => {
    render(
      <ChatInput
        value=""
        onChange={() => {}}
        onSubmit={() => {}}
        isGenerating={false}
        disabled
        onFileUpload={() => {}}
      />,
    );

    expect((screen.getByRole('button', { name: 'Attach' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('hides the attach control when the surface cannot accept a file', () => {
    // The assistant dock renders no context chips yet, so it passes no handler — and a button that
    // opened a file picker whose result nothing reads would be a control that cannot act.
    render(<ChatInput value="" onChange={() => {}} onSubmit={() => {}} isGenerating={false} />);

    expect(screen.queryByRole('button', { name: 'Attach' })).toBeNull();
  });

  it('appends a voice transcription to the current value', () => {
    const onChange = vi.fn();
    const onVoiceTranscription = vi.fn();
    render(
      <ChatInput
        value="existing"
        onChange={onChange}
        onSubmit={() => {}}
        onVoiceTranscription={onVoiceTranscription}
        isGenerating={false}
      />,
    );

    fireEvent.click(screen.getByText('voice-stub'));

    expect(onChange).toHaveBeenCalledWith('existing spoken words');
    expect(onVoiceTranscription).toHaveBeenCalledWith('spoken words');
  });

  it('uses the transcription alone when the input is empty', () => {
    const onChange = vi.fn();
    render(
      <ChatInput
        value=""
        onChange={onChange}
        onSubmit={() => {}}
        onVoiceTranscription={() => {}}
        isGenerating={false}
      />,
    );

    fireEvent.click(screen.getByText('voice-stub'));

    expect(onChange).toHaveBeenCalledWith('spoken words');
  });

  it('hints about mentions only when there are agents', () => {
    const { unmount } = render(
      <ChatInput value="" onChange={() => {}} onSubmit={() => {}} isGenerating={false} agents={AGENTS} />,
    );
    expect(screen.getByText('@mention an agent to invoke')).toBeTruthy();
    unmount();

    render(<ChatInput value="" onChange={() => {}} onSubmit={() => {}} isGenerating={false} />);
    expect(screen.queryByText('@mention an agent to invoke')).toBeNull();
  });

  it('has no accessibility violations', async () => {
    render(<ChatInput value="" onChange={() => {}} onSubmit={() => {}} isGenerating={false} />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
