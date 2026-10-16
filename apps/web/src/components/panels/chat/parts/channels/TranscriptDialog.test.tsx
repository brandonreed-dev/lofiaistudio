import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ChannelMessage } from '@lofiaistudio/shared';
import { TranscriptDialog } from './TranscriptDialog';

const { queries, mutate } = vi.hoisted(() => ({
  queries: { messages: [] as ChannelMessage[], isLoading: false },
  mutate: { send: vi.fn((_text: string, options?: { onSuccess?: () => void }) => options?.onSuccess?.()) },
}));

vi.mock('@/lib/queries/channels', () => ({
  useChannelMessages: () => ({ data: queries.messages, isLoading: queries.isLoading }),
  useSendChannelMessage: () => ({ mutate: mutate.send, isPending: false }),
}));

function message(overrides: Partial<ChannelMessage> = {}): ChannelMessage {
  return {
    id: 'm1',
    channelId: 'c1',
    role: 'user',
    direction: 'in',
    content: 'hello bot',
    timestamp: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function renderDialog(overrides: Partial<Parameters<typeof TranscriptDialog>[0]> = {}) {
  const props = { channelId: 'c1', channelName: 'Brandon DM', onClose: vi.fn(), onFeedback: vi.fn(), ...overrides };
  render(<TranscriptDialog {...props} />);
  return props;
}

describe('TranscriptDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queries.messages = [];
    queries.isLoading = false;
  });

  it('names the channel it is showing', () => {
    renderDialog();

    expect(screen.getByText('Transcript · Brandon DM')).toBeTruthy();
  });

  it('shows a loading state', () => {
    queries.isLoading = true;
    renderDialog();

    expect(screen.getByText('Loading…')).toBeTruthy();
  });

  it('invites the user to message the bot when nothing has happened yet', () => {
    renderDialog();

    expect(screen.getByText(/Message your bot in Telegram/)).toBeTruthy();
  });

  it('renders both directions of the conversation', () => {
    queries.messages = [
      message({ id: 'm1', direction: 'in', content: 'hello bot' }),
      message({ id: 'm2', direction: 'out', content: 'hello human', role: 'assistant' }),
    ];
    renderDialog();

    expect(screen.getByText('hello bot')).toBeTruthy();
    expect(screen.getByText('hello human')).toBeTruthy();
  });

  it('sends a message typed here and clears the box', () => {
    const onFeedback = vi.fn();
    renderDialog({ onFeedback });

    const input = screen.getByLabelText('Message text') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '  ping  ' } });
    fireEvent.click(screen.getByRole('button', { name: /Send/ }));

    expect(mutate.send).toHaveBeenCalledWith('ping', expect.anything());
    expect(onFeedback).toHaveBeenCalledWith('Sent');
    expect(input.value).toBe('');
  });

  it('sends on Enter', () => {
    renderDialog();

    const input = screen.getByLabelText('Message text');
    fireEvent.change(input, { target: { value: 'ping' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mutate.send).toHaveBeenCalledWith('ping', expect.anything());
  });

  it('ignores an empty send', () => {
    renderDialog();

    fireEvent.change(screen.getByLabelText('Message text'), { target: { value: '   ' } });
    fireEvent.keyDown(screen.getByLabelText('Message text'), { key: 'Enter' });

    expect(mutate.send).not.toHaveBeenCalled();
  });

  it('reports a send failure', () => {
    const onFeedback = vi.fn();
    mutate.send.mockImplementationOnce((_text: string, options?: { onError?: () => void }) => options?.onError?.());
    renderDialog({ onFeedback });

    fireEvent.change(screen.getByLabelText('Message text'), { target: { value: 'ping' } });
    fireEvent.click(screen.getByRole('button', { name: /Send/ }));

    expect(onFeedback).toHaveBeenCalledWith('Could not send. Check the channel error for the reason.');
  });

  it('closes through the close button', () => {
    const props = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Close transcript' }));

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});
