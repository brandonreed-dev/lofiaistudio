import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ChatMessage as ChatMessageType } from '@lofiaistudio/shared';
import { ChatMessage } from './ChatMessage';
import { axeViolations, describeViolations } from '@/test/axe';

type Props = ComponentProps<typeof ChatMessage>;

function message(overrides: Partial<ChatMessageType> = {}): ChatMessageType {
  return {
    id: 'm1',
    role: 'assistant',
    content: 'hello',
    timestamp: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function renderMessage(overrides: Partial<Props> = {}) {
  const props: Props = { message: message(), isGenerating: false, streamingContent: '', ...overrides };
  return render(<ChatMessage {...props} />);
}

/** The root element carrying the hover handlers. */
function root(container: HTMLElement): HTMLElement {
  const el = container.firstElementChild;
  if (!(el instanceof HTMLElement)) throw new Error('No root element');
  return el;
}

describe('ChatMessage', () => {
  let writeText: ReturnType<typeof vi.fn>;
  let createObjectURL: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
      writable: true,
    });
    createObjectURL = vi.fn(() => 'blob:mock');
    URL.createObjectURL = createObjectURL as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
  });

  it('renders the message content', () => {
    renderMessage();

    expect(screen.getByText('hello')).toBeTruthy();
  });

  it('labels the author when the message carries one', () => {
    renderMessage({ message: message({ agentName: 'Alpha' }) });

    expect(screen.getByText('Alpha')).toBeTruthy();
  });

  it('marks a reply', () => {
    renderMessage({ message: message({ replyToId: 'm0' }) });

    expect(screen.getByText('Replying to a message')).toBeTruthy();
  });

  it('shows thinking in a collapsible block instead of the bubble text', () => {
    renderMessage({ message: message({ content: '<think>weigh the options</think>Go with blue.' }) });

    expect(screen.getByRole('button', { name: /Thinking/ })).toBeTruthy();
    expect(screen.getByText('Go with blue.')).toBeTruthy();
    expect(screen.queryByText('weigh the options')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Thinking/ }));
    expect(screen.getByText('weigh the options')).toBeTruthy();
  });

  it('says Thinking… while a streaming reply is still inside its block', () => {
    renderMessage({
      message: message({ content: '' }),
      isGenerating: true,
      streamingContent: '<think>still deciding',
      isLast: true,
    });

    expect(screen.getByRole('button', { name: /Thinking…/ })).toBeTruthy();
    expect(screen.queryByText('still deciding')).toBeNull();
  });

  it('renders an image returned in the reply', () => {
    renderMessage({ message: message({ content: '![A cat](/api/files/lofiaistudio/cat.png)' }) });

    expect(screen.getByAltText('A cat')).toBeTruthy();
    expect(screen.queryByText(/!\[A cat\]/)).toBeNull();
  });

  it('renders a choices block as buttons and reports the choice', () => {
    const onChoose = vi.fn();
    renderMessage({
      message: message({ content: 'Pick one:\n```choices\nWarm\nCool\n```' }),
      onChoose,
    });

    expect(screen.queryByText(/```choices/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cool' }));

    expect(onChoose).toHaveBeenCalledWith('m1', 'Cool');
  });

  it('shows the files the prompt referenced', () => {
    renderMessage({
      message: message({
        references: [{ sourceId: 'lofiaistudio', relativePath: 'notes/spec.md', name: 'spec.md' }],
      }),
    });

    expect(screen.getByText('notes/spec.md')).toBeTruthy();
  });

  it('marks an edited message', () => {
    renderMessage({ message: message({ edited: true }) });

    expect(screen.getByText('(edited)')).toBeTruthy();
  });

  it('shows the streaming text for the last assistant message while generating', () => {
    renderMessage({
      message: message({ content: '' }),
      isGenerating: true,
      streamingContent: 'partial…',
      isLast: true,
    });

    expect(screen.getByText('partial…')).toBeTruthy();
  });

  it('ignores the streaming text once the message has content', () => {
    renderMessage({
      message: message({ content: 'final' }),
      isGenerating: true,
      streamingContent: 'partial…',
      isLast: true,
    });

    expect(screen.getByText('final')).toBeTruthy();
    expect(screen.queryByText('partial…')).toBeNull();
  });

  it('ignores the streaming text for a message that is not last', () => {
    renderMessage({
      message: message({ content: '' }),
      isGenerating: true,
      streamingContent: 'partial…',
      isLast: false,
    });

    expect(screen.queryByText('partial…')).toBeNull();
  });

  it('offers read-aloud only for assistant messages with a TTS model', () => {
    // Read-aloud sits in the hover-only action row, like the other controls.
    const withTts = renderMessage({ message: message({ agentName: 'Alpha' }), ttsModelId: 'tts-1' });
    fireEvent.mouseEnter(root(withTts.container));
    expect(screen.getByTitle('Read aloud')).toBeTruthy();
    withTts.unmount();

    const withoutTts = renderMessage({ message: message({ agentName: 'Alpha' }) });
    fireEvent.mouseEnter(root(withoutTts.container));
    expect(screen.queryByTitle('Read aloud')).toBeNull();
  });

  it('hides the actions until the message is hovered', () => {
    const { container } = renderMessage({ onReply: () => {} });
    expect(screen.queryByRole('button', { name: 'Reply' })).toBeNull();

    fireEvent.mouseEnter(root(container));
    expect(screen.getByRole('button', { name: 'Reply' })).toBeTruthy();

    fireEvent.mouseLeave(root(container));
    expect(screen.queryByRole('button', { name: 'Reply' })).toBeNull();
  });

  it('copies the message content', () => {
    const { container } = renderMessage();
    fireEvent.mouseEnter(root(container));

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

    expect(writeText).toHaveBeenCalledWith('hello');
  });

  it('offers copy-code only for assistant messages that contain code', () => {
    const { container } = renderMessage({
      message: message({ content: 'See:\n```js\nconst x = 1;\n```' }),
    });
    fireEvent.mouseEnter(root(container));

    fireEvent.click(screen.getByRole('button', { name: 'Copy code blocks' }));

    expect(writeText).toHaveBeenCalledWith('const x = 1;');
  });

  it('does not offer copy-code for a user message', () => {
    const { container } = renderMessage({ message: message({ role: 'user', content: '```\ncode\n```' }) });
    fireEvent.mouseEnter(root(container));

    expect(screen.queryByRole('button', { name: 'Copy code blocks' })).toBeNull();
  });

  it('downloads the message as a text file', () => {
    const { container } = renderMessage({ message: message({ id: 'abcdef12345' }) });
    fireEvent.mouseEnter(root(container));

    fireEvent.click(screen.getByRole('button', { name: 'Download' }));

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock');
  });

  it('offers Edit only for user messages with a handler', () => {
    const { container, unmount } = renderMessage({
      message: message({ role: 'user', content: 'mine' }),
      onEdit: () => {},
    });
    fireEvent.mouseEnter(root(container));
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
    unmount();

    const assistant = renderMessage({ message: message({ agentName: 'Alpha' }), onEdit: () => {} });
    fireEvent.mouseEnter(root(assistant.container));
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('edits a user message and saves the trimmed text', () => {
    const onEdit = vi.fn();
    const { container } = renderMessage({ message: message({ role: 'user', content: 'mine' }), onEdit });
    fireEvent.mouseEnter(root(container));

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const textarea = screen.getByRole('textbox') as HTMLTextAreaElement;
    expect(textarea.value).toBe('mine');

    fireEvent.change(textarea, { target: { value: '  updated  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onEdit).toHaveBeenCalledWith('m1', 'updated');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('closes the editor without saving when the text is blank', () => {
    const onEdit = vi.fn();
    const { container } = renderMessage({ message: message({ role: 'user', content: 'mine' }), onEdit });
    fireEvent.mouseEnter(root(container));

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onEdit).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('restores the original text when an edit is cancelled', () => {
    const onEdit = vi.fn();
    const { container } = renderMessage({ message: message({ role: 'user', content: 'mine' }), onEdit });
    fireEvent.mouseEnter(root(container));

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'discarded' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onEdit).not.toHaveBeenCalled();
    expect(screen.getByText('mine')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('reports a reply', () => {
    const onReply = vi.fn();
    const { container } = renderMessage({ onReply });
    fireEvent.mouseEnter(root(container));

    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));

    expect(onReply).toHaveBeenCalledWith('m1');
  });

  it('reports a delete', () => {
    const onDelete = vi.fn();
    const { container } = renderMessage({ onDelete });
    fireEvent.mouseEnter(root(container));

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    expect(onDelete).toHaveBeenCalledWith('m1');
  });

  it('reports a retry', () => {
    const onRetry = vi.fn();
    const { container } = renderMessage({ onRetry });
    fireEvent.mouseEnter(root(container));

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(onRetry).toHaveBeenCalledWith('m1');
  });

  it('reports a branch', () => {
    const onBranch = vi.fn();
    const { container } = renderMessage({ onBranch });
    fireEvent.mouseEnter(root(container));

    fireEvent.click(screen.getByRole('button', { name: 'Branch' }));

    expect(onBranch).toHaveBeenCalledWith('m1');
  });

  it('hides the retry and branch actions when no handlers are given', () => {
    const { container } = renderMessage();
    fireEvent.mouseEnter(root(container));

    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Branch' })).toBeNull();
  });

  it('hides the tag control when the message is read-only', () => {
    renderMessage();

    expect(screen.queryByRole('button', { name: 'Add tag' })).toBeNull();
  });

  it('adds a tag through the inline input', () => {
    const onAddTag = vi.fn();
    renderMessage({ onAddTag });

    fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    fireEvent.change(screen.getByLabelText('Tag this message'), { target: { value: 'focus' } });
    fireEvent.keyDown(screen.getByLabelText('Tag this message'), { key: 'Enter' });

    expect(onAddTag).toHaveBeenCalledWith('m1', 'focus');
  });

  it('removes an existing tag from its pill', () => {
    const onRemoveTag = vi.fn();
    renderMessage({ message: message({ tags: ['focus'] }), onRemoveTag });

    fireEvent.click(screen.getByRole('button', { name: 'Remove tag focus' }));

    expect(onRemoveTag).toHaveBeenCalledWith('m1', 'focus');
  });

  it('summarises tool calls for assistant messages', () => {
    renderMessage({
      message: message({
        toolCalls: [
          { name: 'search', status: 'completed' },
          { name: 'fetch', status: 'failed' },
        ],
      }),
    });

    expect(screen.getByText('Tools: 1 completed, 1 failed')).toBeTruthy();
  });

  it('does not show tool calls for user messages', () => {
    renderMessage({
      message: message({ role: 'user', toolCalls: [{ name: 'search', status: 'completed' }] }),
    });

    expect(screen.queryByText(/Tools:/)).toBeNull();
  });

  it('has no accessibility violations', async () => {
    renderMessage();

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
