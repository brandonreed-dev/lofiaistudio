import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ChannelWithStatus } from '@lofiaistudio/shared';
import { ChannelsTab } from './ChannelsTab';

const { queries, mutate } = vi.hoisted(() => ({
  queries: { channels: [] as ChannelWithStatus[], agents: [{ id: 'a1', name: 'JAYNE' }], isLoading: false },
  mutate: {
    update: vi.fn(),
    remove: vi.fn((_id: string, options?: { onSuccess?: () => void }) => options?.onSuccess?.()),
  },
}));

vi.mock('@/lib/queries/channels', () => ({
  useChannels: () => ({ data: queries.channels, isLoading: queries.isLoading }),
  useUpdateChannel: () => ({ mutate: mutate.update }),
  useDeleteChannel: () => ({ mutate: mutate.remove }),
}));
vi.mock('@/lib/queries/collections', () => ({ useCollection: () => ({ data: queries.agents }) }));

const pushToast = vi.fn();
vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: (selector: (state: unknown) => unknown) => selector({ pushToast }),
}));

vi.mock('./PendingApprovals', () => ({ PendingApprovals: () => <div>APPROVALS_STUB</div> }));
vi.mock('./TranscriptDialog', () => ({
  TranscriptDialog: ({ channelName, onClose }: { channelName: string; onClose: () => void }) => (
    <div>
      TRANSCRIPT_STUB:{channelName}
      <button onClick={onClose}>close-transcript</button>
    </div>
  ),
}));
vi.mock('./AddChannelDialog', () => ({
  AddChannelDialog: ({
    initialPlatform,
    onConnected,
    onClose,
  }: {
    initialPlatform: string;
    onConnected: (message: string) => void;
    onClose: () => void;
  }) => (
    <div>
      ADD_DIALOG:{initialPlatform}
      <button onClick={() => onConnected('saved')}>dialog-connect</button>
      <button onClick={onClose}>dialog-close</button>
    </div>
  ),
}));

function channel(overrides: Partial<ChannelWithStatus> = {}): ChannelWithStatus {
  return {
    id: 'c1',
    platform: 'telegram',
    name: 'Brandon DM',
    workspace: '@my_bot',
    agentIds: ['a1'],
    behavior: 'respond',
    enabled: true,
    chatId: '12345',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    relay: { channelId: 'c1', phase: 'polling', attempts: 0 },
    pendingApprovals: 0,
    ...overrides,
  };
}

function renderTab(onFeedback = vi.fn()) {
  render(<ChannelsTab onFeedback={onFeedback} />);
  return onFeedback;
}

describe('ChannelsTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queries.channels = [];
    queries.agents = [{ id: 'a1', name: 'JAYNE' }];
    queries.isLoading = false;
  });

  it('shows a loading state while the list is in flight', () => {
    queries.isLoading = true;
    renderTab();

    expect(screen.getByText('Loading channels…')).toBeTruthy();
  });

  it('shows the empty state with no channels', () => {
    renderTab();

    expect(screen.getByText('No channels yet. Connect a platform below.')).toBeTruthy();
  });

  it('renders a channel with its agent, relay phase and live badge', () => {
    queries.channels = [channel()];
    renderTab();

    expect(screen.getByText('Brandon DM')).toBeTruthy();
    expect(screen.getByText('JAYNE')).toBeTruthy();
    expect(screen.getByText('Live')).toBeTruthy();
  });

  it('reads a paused and an errored relay distinctly', () => {
    queries.channels = [
      channel({
        id: 'c1',
        name: 'Paused one',
        enabled: false,
        relay: { channelId: 'c1', phase: 'stopped', attempts: 0 },
      }),
      channel({
        id: 'c2',
        name: 'Broken one',
        relay: { channelId: 'c2', phase: 'retrying', attempts: 3 },
        lastError: 'Unauthorized',
      }),
    ];
    renderTab();

    expect(screen.getByText('Paused')).toBeTruthy();
    expect(screen.getByText('Error')).toBeTruthy();
    expect(screen.getByText('Unauthorized')).toBeTruthy();
  });

  it('surfaces the approval queue size on the row', () => {
    queries.channels = [channel({ pendingApprovals: 2 })];
    renderTab();

    expect(screen.getByText('2 to approve')).toBeTruthy();
  });

  it('changes the behaviour', () => {
    queries.channels = [channel()];
    renderTab();

    fireEvent.change(screen.getByLabelText('Behavior for Brandon DM'), { target: { value: 'readonly' } });

    expect(mutate.update).toHaveBeenCalledWith({ channelId: 'c1', input: { behavior: 'readonly' } }, expect.anything());
  });

  it('toggles a channel on and off', () => {
    queries.channels = [channel()];
    renderTab();

    fireEvent.click(screen.getByRole('switch', { name: 'Enable Brandon DM' }));

    expect(mutate.update).toHaveBeenCalledWith({ channelId: 'c1', input: { enabled: false } }, expect.anything());
  });

  it('removes a channel and confirms it', () => {
    queries.channels = [channel()];
    renderTab();

    fireEvent.click(screen.getByRole('button', { name: 'Remove Brandon DM' }));

    expect(mutate.remove).toHaveBeenCalledWith('c1', expect.anything());
    expect(pushToast).toHaveBeenCalledWith('Channel removed');
  });

  it('reports an update failure instead of swallowing it', () => {
    queries.channels = [channel()];
    mutate.update.mockImplementationOnce((_args: unknown, options?: { onError?: () => void }) => options?.onError?.());
    const onFeedback = renderTab();

    fireEvent.click(screen.getByRole('switch', { name: 'Enable Brandon DM' }));

    expect(onFeedback).toHaveBeenCalledWith('Could not change the channel.');
  });

  it('opens and closes the transcript', () => {
    queries.channels = [channel()];
    renderTab();

    expect(screen.queryByText(/TRANSCRIPT_STUB/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Transcript' }));
    expect(screen.getByText(/TRANSCRIPT_STUB:Brandon DM/)).toBeTruthy();

    fireEvent.click(screen.getByText('close-transcript'));
    expect(screen.queryByText(/TRANSCRIPT_STUB/)).toBeNull();
  });

  it('enables the platforms with a relay and marks the webhook-only ones', () => {
    renderTab();

    // Both relays this build ships can be added from here …
    expect(screen.getByRole('button', { name: /Telegram/ }).hasAttribute('disabled')).toBe(false);
    expect(screen.getByRole('button', { name: /Slack/ }).hasAttribute('disabled')).toBe(false);
    // … and the ones that need a public webhook say so rather than pretending.
    expect(screen.getAllByText('Coming soon').length).toBeGreaterThan(0);
  });

  it('opens the add dialog from the header and reports the outcome', () => {
    const onFeedback = renderTab();

    fireEvent.click(screen.getByRole('button', { name: /Add channel/ }));
    expect(screen.getByText('ADD_DIALOG:telegram')).toBeTruthy();

    fireEvent.click(screen.getByText('dialog-connect'));
    expect(onFeedback).toHaveBeenCalledWith('saved');
  });

  it('opens the add dialog from a platform tile and closes it', () => {
    renderTab();

    fireEvent.click(screen.getByRole('button', { name: /Telegram/ }));
    expect(screen.getByText('ADD_DIALOG:telegram')).toBeTruthy();

    fireEvent.click(screen.getByText('dialog-close'));
    expect(screen.queryByText(/ADD_DIALOG/)).toBeNull();
  });
});
