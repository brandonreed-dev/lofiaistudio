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
  ChatThread: ({ onOpenParams, onOpenTemplates }: { onOpenParams: () => void; onOpenTemplates: () => void }) => (
    <div>
      THREAD
      <button onClick={onOpenParams}>thread-params</button>
      <button onClick={onOpenTemplates}>thread-templates</button>
    </div>
  ),
}));

function renderTab(overrides: Partial<Parameters<typeof TextChatTab>[0]> = {}) {
  return render(
    <TextChatTab onOpenParams={vi.fn()} onOpenHistory={vi.fn()} onOpenTemplates={vi.fn()} {...overrides} />,
  );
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

  it('forwards the thread params and templates callbacks', () => {
    const onOpenParams = vi.fn();
    const onOpenTemplates = vi.fn();
    renderTab({ onOpenParams, onOpenTemplates });

    fireEvent.click(screen.getByText('thread-params'));
    fireEvent.click(screen.getByText('thread-templates'));

    expect(onOpenParams).toHaveBeenCalledTimes(1);
    expect(onOpenTemplates).toHaveBeenCalledTimes(1);
  });
});
