import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AddChannelDialog } from './AddChannelDialog';

const { channels } = vi.hoisted(() => ({ channels: { addChannel: vi.fn(() => ({ id: 'c1' })) } }));

vi.mock('@/stores/channelsStore', () => ({
  useChannelsStore: (selector: (state: typeof channels) => unknown) => selector(channels),
}));

vi.mock('@/lib/queries/collections', () => ({
  useCollection: () => ({ data: [{ id: 'a1', name: 'JAYNE' }] }),
}));

function renderDialog(overrides: Partial<Parameters<typeof AddChannelDialog>[0]> = {}) {
  const props = { initialPlatform: 'slack' as const, onClose: vi.fn(), onConnected: vi.fn(), ...overrides };
  render(<AddChannelDialog {...props} />);
  return props;
}

describe('AddChannelDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the platform, token, channel, agent and behavior fields', () => {
    renderDialog();

    expect(screen.getByRole('heading', { name: 'Add channel' })).toBeTruthy();
    expect(screen.getByLabelText('Platform')).toBeTruthy();
    expect(screen.getByLabelText('Bot token / webhook URL')).toBeTruthy();
    expect(screen.getByLabelText('Channel or room')).toBeTruthy();
    expect(screen.getByLabelText('Agent')).toBeTruthy();
    expect(screen.getByLabelText('Behavior')).toBeTruthy();
  });

  it('adds a channel and reports the honest relay result', async () => {
    const props = renderDialog();

    fireEvent.change(screen.getByLabelText('Channel or room'), { target: { value: '#ops-alerts' } });
    fireEvent.change(screen.getByLabelText('Bot token / webhook URL'), { target: { value: 'xoxb-token' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));

    await waitFor(() =>
      expect(channels.addChannel).toHaveBeenCalledWith(
        expect.objectContaining({ platform: 'slack', name: '#ops-alerts', agentIds: ['a1'] }),
      ),
    );
    expect(props.onConnected).toHaveBeenCalledWith(expect.stringContaining('not enabled'));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('closes without connecting when cancelled', () => {
    const props = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(channels.addChannel).not.toHaveBeenCalled();
  });

  it('reports the chosen platform and behavior', async () => {
    const props = renderDialog();

    fireEvent.change(screen.getByLabelText('Platform'), { target: { value: 'telegram' } });
    fireEvent.change(screen.getByLabelText('Behavior'), { target: { value: 'readonly' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));

    await waitFor(() =>
      expect(channels.addChannel).toHaveBeenCalledWith(
        expect.objectContaining({ platform: 'telegram', behavior: 'readonly' }),
      ),
    );
    expect(props.onConnected).toHaveBeenCalledWith(expect.stringContaining('Telegram'));
  });
});
