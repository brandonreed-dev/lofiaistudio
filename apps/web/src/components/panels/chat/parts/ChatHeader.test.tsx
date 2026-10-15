import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ChatHeader } from './ChatHeader';
import type { ChatPanelTab } from '../types';

const { chat, channels } = vi.hoisted(() => ({
  chat: { sessions: {} as Record<string, unknown[]>, templates: [] as unknown[] },
  channels: { channels: [] as unknown[] },
}));

vi.mock('@/stores/chatStore', () => ({
  useChatStore: (selector: (state: typeof chat) => unknown) => selector(chat),
}));
vi.mock('@/stores/channelsStore', () => ({
  useChannelsStore: (selector: (state: typeof channels) => unknown) => selector(channels),
}));

function renderHeader(overrides: Partial<Parameters<typeof ChatHeader>[0]> = {}) {
  const props = {
    tab: 'chat' as ChatPanelTab,
    onTab: vi.fn(),
    onNewChat: vi.fn(),
    onSearch: vi.fn(),
    onExport: vi.fn(),
    canExport: false,
    ...overrides,
  };
  render(<ChatHeader {...props} />);
  return props;
}

describe('ChatHeader', () => {
  beforeEach(() => {
    chat.sessions = {};
    chat.templates = [];
    channels.channels = [];
  });

  it('renders the panel title', () => {
    renderHeader();

    expect(screen.getByRole('heading', { name: 'Chat' })).toBeTruthy();
  });

  it('shows live counts on the History, Templates and Channels tabs', () => {
    chat.sessions = { s1: [], s2: [], s3: [] };
    chat.templates = [{}];
    channels.channels = [{}, {}];
    renderHeader();

    expect(screen.getByRole('button', { name: 'History 3' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Templates 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Channels 2' })).toBeTruthy();
  });

  it('reports tab switches', () => {
    const props = renderHeader();

    fireEvent.click(screen.getByRole('button', { name: 'Group' }));
    fireEvent.click(screen.getByRole('button', { name: /^Channels/ }));

    expect(props.onTab).toHaveBeenNthCalledWith(1, 'group');
    expect(props.onTab).toHaveBeenNthCalledWith(2, 'channels');
  });

  it('starts a new chat', () => {
    const props = renderHeader();

    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));

    expect(props.onNewChat).toHaveBeenCalledTimes(1);
  });

  it('offers search and export only on the chat tab, and export only when there is something to export', () => {
    renderHeader({ canExport: false });
    expect(screen.getByRole('button', { name: 'Search conversations' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
  });

  it('reports search and export', () => {
    const props = renderHeader({ canExport: true });

    fireEvent.click(screen.getByRole('button', { name: 'Search conversations' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));

    expect(props.onSearch).toHaveBeenCalledTimes(1);
    expect(props.onExport).toHaveBeenCalledTimes(1);
  });

  it('hides the chat-only actions on the other tabs', () => {
    renderHeader({ tab: 'history', canExport: true });

    expect(screen.queryByRole('button', { name: 'Search conversations' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
    expect(screen.getByRole('button', { name: 'New chat' })).toBeTruthy();
  });
});
