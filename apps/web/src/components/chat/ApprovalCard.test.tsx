import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ChatApprovalRequest } from '@lofiaistudio/shared';
import { ApprovalCard } from './ApprovalCard';
import { useChatStore } from '@/stores/chatStore';

/**
 * Tests for the card a held tool call renders.
 *
 * The point of the surface is that it is the *only* way a write can happen, so what is pinned here is
 * that it names the action in the policy's words, that it says plainly that nothing has run, that the two
 * answers go where the loop is waiting — and that it disappears the moment the call is answered, so a
 * second click cannot send a second decision.
 */
const mocks = vi.hoisted(() => ({ sendToolApproval: vi.fn(() => true) }));

vi.mock('@/lib/services/chatService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/services/chatService')>()),
  sendToolApproval: mocks.sendToolApproval,
}));

const request: ChatApprovalRequest = {
  requestId: 'req-1',
  callId: 'call-1',
  name: 's_board',
  kind: 'studio',
  reason: '“Board task” — Add a card to the task board, into the column and priority the input names.',
};

describe('ApprovalCard', () => {
  beforeEach(() => {
    mocks.sendToolApproval.mockClear();
    useChatStore.setState({ pendingApproval: null });
  });

  it('renders nothing when no call is held', () => {
    const { container } = render(<ApprovalCard />);

    expect(container.innerHTML).toBe('');
  });

  it('names the action in the policy’s words, and says nothing has run', () => {
    useChatStore.setState({ pendingApproval: request });
    render(<ApprovalCard />);

    expect(screen.getByRole('region', { name: 'Approval needed' })).toBeTruthy();
    expect(screen.getByText('Needs your approval')).toBeTruthy();
    expect(screen.getByText(/Add a card to the task board/)).toBeTruthy();
    // The family and the tool are shown, in small type, so the reader knows what they are allowing.
    expect(screen.getByText(/A Studio action/)).toBeTruthy();
    expect(screen.getByText('s_board')).toBeTruthy();
    expect(screen.getByText(/nothing has run/)).toBeTruthy();
  });

  it('names an ArtCraft or MCP action rather than rendering undefined', () => {
    useChatStore.setState({
      pendingApproval: { ...request, name: 'c_wordcraft_doc_new', kind: 'craft' },
    });
    const { unmount } = render(<ApprovalCard />);
    expect(screen.getByText(/An ArtCraft action/)).toBeTruthy();
    unmount();

    useChatStore.setState({
      pendingApproval: { ...request, name: 'mcp_unity_create_object', kind: 'mcp' },
    });
    render(<ApprovalCard />);
    expect(screen.getByText(/An MCP tool/)).toBeTruthy();
  });

  it('offers exactly two answers — no Edit, since there is no form to edit with', () => {
    useChatStore.setState({ pendingApproval: request });
    render(<ApprovalCard />);

    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Allow once' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Skip' })).toBeTruthy();
  });

  it('sends the grant on the request’s socket, and clears the card at once', () => {
    useChatStore.setState({ pendingApproval: request });
    render(<ApprovalCard />);

    fireEvent.click(screen.getByRole('button', { name: 'Allow once' }));

    expect(mocks.sendToolApproval).toHaveBeenCalledWith('req-1', 'call-1', true);
    expect(useChatStore.getState().pendingApproval).toBeNull();
    expect(screen.queryByText('Needs your approval')).toBeNull();
  });

  it('sends a skip as a skip', () => {
    useChatStore.setState({ pendingApproval: request });
    render(<ApprovalCard />);

    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));

    expect(mocks.sendToolApproval).toHaveBeenCalledWith('req-1', 'call-1', false);
    expect(useChatStore.getState().pendingApproval).toBeNull();
  });
});
