import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TextChatTab } from './TextChatTab';

vi.mock('./ChatSidebar', () => ({
  ChatSidebar: ({ onViewAll }: { onViewAll: () => void }) => (
    <div>
      SIDEBAR
      <button onClick={onViewAll}>sidebar-view-all</button>
    </div>
  ),
}));
vi.mock('./ChatThread', () => ({
  ChatThread: ({ onOpenParams, onOpenPrompts }: { onOpenParams: () => void; onOpenPrompts: () => void }) => (
    <div>
      THREAD
      <button onClick={onOpenParams}>thread-params</button>
      <button onClick={onOpenPrompts}>thread-prompts</button>
    </div>
  ),
}));

function renderTab(overrides: Partial<Parameters<typeof TextChatTab>[0]> = {}) {
  return render(<TextChatTab onOpenParams={vi.fn()} onOpenHistory={vi.fn()} onOpenPrompts={vi.fn()} {...overrides} />);
}

describe('TextChatTab', () => {
  it('renders the sidebar beside the thread', () => {
    renderTab();

    expect(screen.getByText('SIDEBAR')).toBeTruthy();
    expect(screen.getByText('THREAD')).toBeTruthy();
  });

  it('forwards the sidebar view-all jump to the history tab', () => {
    const onOpenHistory = vi.fn();
    renderTab({ onOpenHistory });

    fireEvent.click(screen.getByText('sidebar-view-all'));

    expect(onOpenHistory).toHaveBeenCalledTimes(1);
  });

  it('forwards the thread params and prompts callbacks', () => {
    const onOpenParams = vi.fn();
    const onOpenPrompts = vi.fn();
    renderTab({ onOpenParams, onOpenPrompts });

    fireEvent.click(screen.getByText('thread-params'));
    fireEvent.click(screen.getByText('thread-prompts'));

    expect(onOpenParams).toHaveBeenCalledTimes(1);
    expect(onOpenPrompts).toHaveBeenCalledTimes(1);
  });
});
