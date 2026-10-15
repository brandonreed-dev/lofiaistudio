import { create } from 'zustand';
import type { Channel, ChannelBehavior } from '@/components/panels/chat/types';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import { STORAGE_KEYS } from './shared';

/**
 * Locally-configured chat channels.
 *
 * A channel is a saved intent (platform, room, agents, behaviour) that lives in
 * localStorage. The platform relays are deferred, so nothing here talks to a
 * network — `verifyChannelToken` in `channelsService` is the seam for that.
 */
interface ChannelsState {
  channels: Channel[];
  addChannel: (input: {
    platform: Channel['platform'];
    name: string;
    workspace: string;
    agentIds: string[];
    behavior: ChannelBehavior;
    enabled?: boolean;
  }) => Channel;
  updateChannel: (id: string, updates: Partial<Omit<Channel, 'id' | 'createdAt'>>) => void;
  removeChannel: (id: string) => void;
  toggleChannel: (id: string) => void;
  setBehavior: (id: string, behavior: ChannelBehavior) => void;
}

export const useChannelsStore = create<ChannelsState>((set, get) => ({
  channels: readJsonStorage<Channel[]>(STORAGE_KEYS.channels.list, []),

  addChannel: (input) => {
    const channel: Channel = {
      id: crypto.randomUUID(),
      platform: input.platform,
      name: input.name.trim() || '#new-channel',
      workspace: input.workspace.trim() || 'New connection',
      agentIds: input.agentIds,
      behavior: input.behavior,
      enabled: input.enabled ?? true,
      createdAt: new Date().toISOString(),
    };
    set((state) => ({ channels: [...state.channels, channel] }));
    writeJsonStorage(STORAGE_KEYS.channels.list, get().channels);
    return channel;
  },

  updateChannel: (id, updates) => {
    set((state) => ({ channels: state.channels.map((c) => (c.id === id ? { ...c, ...updates } : c)) }));
    writeJsonStorage(STORAGE_KEYS.channels.list, get().channels);
  },

  removeChannel: (id) => {
    set((state) => ({ channels: state.channels.filter((c) => c.id !== id) }));
    writeJsonStorage(STORAGE_KEYS.channels.list, get().channels);
  },

  toggleChannel: (id) => {
    set((state) => ({ channels: state.channels.map((c) => (c.id === id ? { ...c, enabled: !c.enabled } : c)) }));
    writeJsonStorage(STORAGE_KEYS.channels.list, get().channels);
  },

  setBehavior: (id, behavior) => {
    set((state) => ({ channels: state.channels.map((c) => (c.id === id ? { ...c, behavior } : c)) }));
    writeJsonStorage(STORAGE_KEYS.channels.list, get().channels);
  },
}));
