import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ChannelApproval } from '@lofiaistudio/shared';
import { PendingApprovals } from './PendingApprovals';

const { queries, mutate } = vi.hoisted(() => ({
  queries: { approvals: [] as ChannelApproval[] },
  mutate: {
    approve: vi.fn((_args: unknown, options?: { onSuccess?: () => void }) => options?.onSuccess?.()),
    reject: vi.fn((_id: string, options?: { onSuccess?: () => void }) => options?.onSuccess?.()),
  },
}));

vi.mock('@/lib/queries/channels', () => ({
  useApprovals: () => ({ data: queries.approvals }),
  useResolveApproval: () => ({
    approve: { mutate: mutate.approve, isPending: false },
    reject: { mutate: mutate.reject, isPending: false },
  }),
}));

function approval(overrides: Partial<ChannelApproval> = {}): ChannelApproval {
  return {
    id: 'a1',
    channelId: 'c1',
    chatId: '12345',
    inboundText: 'what is local AI?',
    draftReply: 'Local AI runs on your machine.',
    status: 'pending',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('PendingApprovals', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queries.approvals = [];
  });

  it('renders nothing when there is nothing waiting', () => {
    const { container } = render(<PendingApprovals onFeedback={vi.fn()} />);

    expect(container.firstChild).toBeNull();
  });

  it('ignores approvals that are no longer pending', () => {
    queries.approvals = [approval({ status: 'approved' })];
    const { container } = render(<PendingApprovals onFeedback={vi.fn()} />);

    expect(container.firstChild).toBeNull();
  });

  it('shows the message and the drafted reply', () => {
    queries.approvals = [approval()];
    render(<PendingApprovals onFeedback={vi.fn()} />);

    expect(screen.getByText(/what is local AI\?/)).toBeTruthy();
    expect(screen.getByLabelText('Draft reply to what is local AI?')).toHaveProperty(
      'value',
      'Local AI runs on your machine.',
    );
  });

  it('sends the draft unchanged when it was not edited', () => {
    const onFeedback = vi.fn();
    queries.approvals = [approval()];
    render(<PendingApprovals onFeedback={onFeedback} />);

    fireEvent.click(screen.getByRole('button', { name: /Approve & send/ }));

    expect(mutate.approve).toHaveBeenCalledWith({ approvalId: 'a1' }, expect.anything());
    expect(onFeedback).toHaveBeenCalledWith('Reply sent');
  });

  it('sends the edited wording when the draft was changed', () => {
    queries.approvals = [approval()];
    render(<PendingApprovals onFeedback={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Draft reply to what is local AI?'), {
      target: { value: 'Runs locally, no cloud.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Approve & send/ }));

    expect(mutate.approve).toHaveBeenCalledWith(
      { approvalId: 'a1', text: 'Runs locally, no cloud.' },
      expect.anything(),
    );
  });

  it('discards a draft', () => {
    const onFeedback = vi.fn();
    queries.approvals = [approval()];
    render(<PendingApprovals onFeedback={onFeedback} />);

    fireEvent.click(screen.getByRole('button', { name: /Discard/ }));

    expect(mutate.reject).toHaveBeenCalledWith('a1', expect.anything());
    expect(onFeedback).toHaveBeenCalledWith('Draft discarded');
  });

  it('reports a failure to send', () => {
    const onFeedback = vi.fn();
    mutate.approve.mockImplementationOnce((_args: unknown, options?: { onError?: () => void }) => options?.onError?.());
    queries.approvals = [approval()];
    render(<PendingApprovals onFeedback={onFeedback} />);

    fireEvent.click(screen.getByRole('button', { name: /Approve & send/ }));

    expect(onFeedback).toHaveBeenCalledWith('Could not send the reply. Check the channel error.');
  });

  it('reports a failure to discard', () => {
    const onFeedback = vi.fn();
    mutate.reject.mockImplementationOnce((_id: string, options?: { onError?: () => void }) => options?.onError?.());
    queries.approvals = [approval()];
    render(<PendingApprovals onFeedback={onFeedback} />);

    fireEvent.click(screen.getByRole('button', { name: /Discard/ }));

    expect(onFeedback).toHaveBeenCalledWith('Could not discard the draft.');
  });
});
