import { beforeEach, describe, expect, it } from 'vitest';
import { useChannelsStore } from './channelsStore';
import { installMemoryStorage } from './shared/testStorage';
import { STORAGE_KEYS } from './shared';
import type { Channel } from '@/components/panels/chat/types';

installMemoryStorage();

const base = {
  platform: 'slack' as const,
  name: '#ops-alerts',
  workspace: 'Acme workspace',
  agentIds: ['a1'],
  behavior: 'approval' as const,
};

describe('channelsStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useChannelsStore.setState({ channels: [] });
  });

  it('adds a channel with a generated id and defaults', () => {
    const channel = useChannelsStore.getState().addChannel(base);

    expect(channel.id).toBeTruthy();
    expect(channel.enabled).toBe(true);
    expect(channel.createdAt).toBeTruthy();
    expect(useChannelsStore.getState().channels).toHaveLength(1);
  });

  it('falls back to placeholder names for a blank channel/workspace', () => {
    const channel = useChannelsStore.getState().addChannel({ ...base, name: '  ', workspace: '' });

    expect(channel.name).toBe('#new-channel');
    expect(channel.workspace).toBe('New connection');
  });

  it('persists every mutation through to storage', () => {
    const channel = useChannelsStore.getState().addChannel(base);
    const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEYS.channels.list) ?? '[]') as Channel[];

    expect(stored().map((c) => c.id)).toEqual([channel.id]);

    useChannelsStore.getState().toggleChannel(channel.id);
    expect(stored()[0].enabled).toBe(false);

    useChannelsStore.getState().setBehavior(channel.id, 'readonly');
    expect(stored()[0].behavior).toBe('readonly');

    useChannelsStore.getState().updateChannel(channel.id, { name: '#renamed' });
    expect(stored()[0].name).toBe('#renamed');

    useChannelsStore.getState().removeChannel(channel.id);
    expect(stored()).toEqual([]);
  });

  it('leaves other channels alone when updating one', () => {
    const first = useChannelsStore.getState().addChannel(base);
    const second = useChannelsStore.getState().addChannel({ ...base, name: '#local-ai' });

    useChannelsStore.getState().toggleChannel(first.id);

    const channels = useChannelsStore.getState().channels;
    expect(channels.find((c) => c.id === first.id)?.enabled).toBe(false);
    expect(channels.find((c) => c.id === second.id)?.enabled).toBe(true);
  });
});
