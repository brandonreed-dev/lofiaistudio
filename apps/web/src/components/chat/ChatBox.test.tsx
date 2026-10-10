import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { ChatBox, type ChatParticipant } from './ChatBox';
import * as chatService from '@/lib/services/chatService';
import { DEFAULT_TEXT_PARAMS } from '@lofiaistudio/shared';
import type { ChatStreamCallbacks } from '@/lib/services/chatService';
import { axeViolations, describeViolations } from '@/test/axe';

vi.mock('@/lib/services/chatService', () => ({
  openChatStream: vi.fn(),
}));

vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
}));

const mocked = vi.mocked(chatService);

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

function participant(overrides: Partial<ChatParticipant> = {}): ChatParticipant {
  return {
    kind: 'agent',
    id: 'p1',
    agentId: 'p1',
    name: 'Alpha',
    role: 'writer',
    avatar: 'A',
    colorA: '#111',
    colorB: '#222',
    model: 'gemma3',
    greeting: undefined,
    ...overrides,
  };
}

function stream(index = 0): { callbacks: ChatStreamCallbacks } {
  const call = mocked.openChatStream.mock.calls[index];
  return { callbacks: call[1] as ChatStreamCallbacks };
}

function sendMessage(text: string) {
  const textarea = screen.getByPlaceholderText('Message Alpha...');
  fireEvent.change(textarea, { target: { value: text } });
  fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false });
}

describe('ChatBox', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when closed', () => {
    const { container } = render(<ChatBox isOpen={false} participant={null} onClose={() => {}} />);
    expect(container.innerHTML).toBe('');
  });

  it('seeds a greeting for the selected participant', () => {
    render(<ChatBox isOpen participant={participant()} onClose={() => {}} />);
    expect(screen.getByText('Hi, I am Alpha. How can I help?')).toBeTruthy();
  });

  it('uses the participant greeting when one is configured', () => {
    render(<ChatBox isOpen participant={participant({ greeting: 'Welcome aboard!' })} onClose={() => {}} />);
    expect(screen.getByText('Welcome aboard!')).toBeTruthy();
  });

  it('keeps per-participant histories isolated', () => {
    const alpha = participant();
    const { rerender } = render(<ChatBox isOpen participant={alpha} onClose={() => {}} />);

    sendMessage('Hello');
    act(() => stream().callbacks.onComplete('Reply from Alpha'));

    expect(screen.getByText('Reply from Alpha')).toBeTruthy();

    // Switch to Beta — Alpha's history must not leak in.
    rerender(
      <ChatBox
        isOpen
        participant={participant({
          id: 'p2',
          agentId: 'p2',
          name: 'Beta',
          avatar: 'B',
          colorA: '#333',
          colorB: '#444',
        })}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText('Hi, I am Beta. How can I help?')).toBeTruthy();
    expect(screen.queryByText('Reply from Alpha')).toBeNull();

    // Switching back restores Alpha's history.
    rerender(<ChatBox isOpen participant={alpha} onClose={() => {}} />);
    expect(screen.getByText('Reply from Alpha')).toBeTruthy();
  });

  it('blocks sending when the participant has no model configured', () => {
    const noModel = participant({ model: undefined });
    render(<ChatBox isOpen participant={noModel} onClose={() => {}} />);

    sendMessage('what models do you run?');

    expect(screen.getByText(/does not have a text model configured/)).toBeTruthy();
    expect(mocked.openChatStream).not.toHaveBeenCalled();
  });

  it('streams tokens and commits the completed reply', () => {
    render(<ChatBox isOpen participant={participant()} onClose={() => {}} />);
    sendMessage('Hi');

    expect(mocked.openChatStream).toHaveBeenCalledTimes(1);
    const { request } = { request: mocked.openChatStream.mock.calls[0][0] as { modelId: string; params: unknown } };
    expect(request.modelId).toBe('gemma3');
    expect(request.params).toEqual(DEFAULT_TEXT_PARAMS);

    act(() => stream().callbacks.onToken('Hel'));
    expect(screen.getByText('Hel')).toBeTruthy();

    act(() => stream().callbacks.onToken('lo!'));
    act(() => stream().callbacks.onComplete('Hello!'));

    expect(screen.getByText('Hello!')).toBeTruthy();
    expect(screen.queryByText('Hel')).toBeNull();
  });

  it('removes the placeholder message on error and shows the error', () => {
    render(<ChatBox isOpen participant={participant()} onClose={() => {}} />);
    sendMessage('Hi');

    act(() => stream().callbacks.onError('model exploded'));

    expect(screen.getByText('model exploded')).toBeTruthy();
    // The user message survives; the assistant placeholder is gone.
    expect(screen.getByText('Hi')).toBeTruthy();
    expect(screen.queryByText('...')).toBeNull();
  });

  it('disposes an in-flight stream when the participant changes', () => {
    const dispose = vi.fn();
    mocked.openChatStream.mockReturnValue(dispose);
    const { rerender } = render(<ChatBox isOpen participant={participant()} onClose={() => {}} />);
    sendMessage('Hi');
    expect(dispose).not.toHaveBeenCalled();

    rerender(
      <ChatBox
        isOpen
        participant={participant({
          id: 'p2',
          agentId: 'p2',
          name: 'Beta',
          avatar: 'B',
          colorA: '#333',
          colorB: '#444',
        })}
        onClose={() => {}}
      />,
    );

    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('has no accessibility violations', async () => {
    render(<ChatBox isOpen participant={participant()} onClose={() => {}} />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
