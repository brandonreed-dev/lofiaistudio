import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { Channel } from '../../types';
import { ChannelsTab } from './ChannelsTab';

const { channels } = vi.hoisted(() => ({
  channels: {
    channels: [] as Channel[],
    removeChannel: vi.fn(),
    toggleChannel: vi.fn(),
    setBehavior: vi.fn(),
  },
}));

vi.mock('@/stores/channelsStore', () => ({
  useChannelsStore: (selector: (state: typeof channels) => unknown) => selector(channels),
}));

vi.mock('@/lib/queries/collections', () => ({
  useCollection: () => ({ data: [{ id: 'a1', name: 'JAYNE' }] }),
}));

const pushToast = vi.fn();
vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: (selector: (state: unknown) => unknown) => selector({ pushToast }),
}));

vi.mock('./AddChannelDialog', () => ({
  AddChannelDialog: ({ onConnected, onClose }: { onConnected: (m: string) => void; onClose: () => void }) => (
    <div>
      ADD_DIALOG
      <button onClick={() => onConnected('saved locally')}>dialog-connect</button>
      <button onClick={onClose}>dialog-close</button>
    </div>
  ),
}));

function channel(overrides: Partial<Channel> = {}): Channel {
  return {
    id: 'c1',
    platform: 'slack',
    name: '#ops-alerts',
    workspace: 'Acme workspace',
    agentIds: ['a1'],
    behavior: 'approval',
    enabled: true,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('ChannelsTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    channels.channels = [];
  });

  it('shows the empty state with no channels', () => {
    render(<ChannelsTab />);

    expect(screen.getByText('No channels yet. Connect a platform below.')).toBeTruthy();
  });

  it('renders a row per channel with its agent chip and local status', () => {
    channels.channels = [channel()];
    render(<ChannelsTab />);

    expect(screen.getByText('#ops-alerts')).toBeTruthy();
    expect(screen.getByText('JAYNE')).toBeTruthy();
    expect(screen.getByText('Local')).toBeTruthy();
  });

  it('reports a paused channel', () => {
    channels.channels = [channel({ enabled: false })];
    render(<ChannelsTab />);

    expect(screen.getByText('Paused')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Enable #ops-alerts' })).toBeTruthy();
  });

  it('changes the behavior', () => {
    channels.channels = [channel()];
    render(<ChannelsTab />);

    fireEvent.change(screen.getByLabelText('Behavior for #ops-alerts'), { target: { value: 'readonly' } });

    expect(channels.setBehavior).toHaveBeenCalledWith('c1', 'readonly');
  });

  it('toggles a channel', () => {
    channels.channels = [channel()];
    render(<ChannelsTab />);

    fireEvent.click(screen.getByRole('switch', { name: 'Enable #ops-alerts' }));

    expect(channels.toggleChannel).toHaveBeenCalledWith('c1');
  });

  it('removes a channel and reports it', () => {
    channels.channels = [channel()];
    render(<ChannelsTab />);

    fireEvent.click(screen.getByRole('button', { name: 'Remove #ops-alerts' }));

    expect(channels.removeChannel).toHaveBeenCalledWith('c1');
    expect(pushToast).toHaveBeenCalledWith('Channel removed');
  });

  it('opens the add dialog from a platform tile', () => {
    render(<ChannelsTab />);

    expect(screen.queryByText('ADD_DIALOG')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Discord/ }));

    expect(screen.getByText('ADD_DIALOG')).toBeTruthy();
  });

  it('reports the connection result and closes the dialog', () => {
    render(<ChannelsTab />);

    fireEvent.click(screen.getByRole('button', { name: /Slack/ }));
    fireEvent.click(screen.getByText('dialog-connect'));

    expect(pushToast).toHaveBeenCalledWith('saved locally');

    fireEvent.click(screen.getByRole('button', { name: /Discord/ }));
    fireEvent.click(screen.getByText('dialog-close'));
    expect(screen.queryByText('ADD_DIALOG')).toBeNull();
  });

  it('opens the add dialog from the header button', () => {
    render(<ChannelsTab />);

    fireEvent.click(screen.getByRole('button', { name: /Add channel/ }));

    expect(screen.getByText('ADD_DIALOG')).toBeTruthy();
  });

  it('renders a channel with no agents attached', () => {
    channels.channels = [channel({ agentIds: [] })];
    render(<ChannelsTab />);

    expect(screen.getByText('No agents')).toBeTruthy();
  });
});
