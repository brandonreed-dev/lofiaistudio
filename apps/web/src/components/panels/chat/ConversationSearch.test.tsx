import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { ConversationSearch } from './ConversationSearch';
import * as chatService from '@/lib/services/chatService';
import { axeViolations, describeViolations } from '@/test/axe';

vi.mock('@/lib/services/chatService', () => ({
  searchChatMessages: vi.fn(async () => []),
}));

const searchChatMessages = vi.mocked(chatService.searchChatMessages);

const RESULTS: chatService.ChatSearchResult[] = [
  { id: 'm1', sessionId: 's1', role: 'user', content: 'hello world', timestamp: '2026-01-01T00:00:00.000Z' },
  { id: 'm2', sessionId: 's2', role: 'assistant', content: 'hi there', timestamp: '2026-01-02T00:00:00.000Z' },
];

describe('ConversationSearch', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    searchChatMessages.mockReset();
    searchChatMessages.mockResolvedValue(RESULTS);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not search for an empty query', async () => {
    render(<ConversationSearch onClose={() => {}} onNavigate={() => {}} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(searchChatMessages).not.toHaveBeenCalled();
  });

  it('debounces and searches all sessions by default (sessionId omitted)', async () => {
    const onNavigate = vi.fn();
    render(<ConversationSearch onClose={() => {}} onNavigate={onNavigate} currentSessionId="s1" />);

    fireEvent.change(screen.getByPlaceholderText(/Search messages/), { target: { value: 'hello' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(searchChatMessages).toHaveBeenCalledTimes(1);
    expect(searchChatMessages).toHaveBeenCalledWith('hello', { sessionId: null, limit: 50 });

    // Results render.
    expect(screen.getByText(/hello world/)).toBeTruthy();
    // Clicking a result navigates to its session/message.
    fireEvent.click(screen.getByText(/hello world/));
    expect(onNavigate).toHaveBeenCalledWith('s1', 'm1');
  });

  it('narrows to the current session when scope is "current"', async () => {
    render(<ConversationSearch onClose={() => {}} onNavigate={() => {}} currentSessionId="s9" />);

    fireEvent.change(screen.getByPlaceholderText(/Search messages/), { target: { value: 'q' } });
    // Switch the scope dropdown to "Current session".
    fireEvent.change(screen.getByDisplayValue('All sessions'), { target: { value: 'current' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(searchChatMessages).toHaveBeenCalledWith('q', { sessionId: 's9', limit: 50 });
  });

  it('has no accessibility violations', async () => {
    // axe waits on timers internally, so it cannot run under the suite's fake ones.
    vi.useRealTimers();
    render(<ConversationSearch onClose={() => {}} onNavigate={() => {}} />);

    // `document.body`, not the render container: the dialog portals, so a scoped
    // check would silently report clean (see `test/axe.ts`).
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
