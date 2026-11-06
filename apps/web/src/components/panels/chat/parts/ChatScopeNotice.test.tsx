import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ChatSession } from '@lofiaistudio/shared';
import { useChatStore } from '@/stores/chatStore';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { ChatScopeNotice } from './ChatScopeNotice';

/**
 * The strip that resolves `P-4`.
 *
 * What it must do is narrow: appear **only** when the open conversation is outside the scope, name both
 * projects, and offer both ways out. What it must not do is switch the scope on its own — the assertions
 * below are on the *clicks*, not on a render-time side effect.
 */
installMemoryStorage();

const scope = vi.hoisted(() => ({
  label: 'All projects',
  scopeId: '',
  setScopeId: vi.fn(),
  isVisible: (_record: unknown) => true,
}));

vi.mock('../../shared/useProjectScope', () => ({
  useProjectScope: () => ({
    projects: [
      { id: 'project-internal', name: 'Internal' },
      { id: 'project-aiclip', name: 'AI Clips' },
    ],
    scopeId: scope.scopeId,
    effectiveScopeId: scope.scopeId,
    project: undefined,
    label: scope.label,
    setScopeId: scope.setScopeId,
    isVisible: scope.isVisible,
    createProjectId: 'project-internal',
  }),
}));

function session(overrides: Partial<ChatSession> = {}): ChatSession {
  return {
    id: 's1',
    name: 'Release notes',
    modelId: '',
    pinnedMessageIds: [],
    tags: [],
    messageCount: 2,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  scope.label = 'LoFi AI Studio';
  scope.scopeId = 'project-lofiaistudio';
  scope.isVisible = () => true;
  scope.setScopeId.mockClear();
  useProjectScopeStore.setState({ scopeId: '' });
  useChatStore.setState({ currentSessionId: 's1', sessionMeta: { s1: session({ projectId: 'project-aiclip' }) } });
});

describe('ChatScopeNotice', () => {
  it('says nothing while the open conversation is in scope', () => {
    render(<ChatScopeNotice />);

    // The normal case gets no banner: the rail already lists what the thread is showing.
    expect(screen.queryByTestId('chat-scope-notice')).toBeNull();
  });

  it('names the conversation project and the scope when they differ', () => {
    scope.isVisible = () => false;
    render(<ChatScopeNotice />);

    const notice = screen.getByTestId('chat-scope-notice');
    expect(notice.textContent).toContain('AI Clips');
    expect(notice.textContent).toContain('LoFi AI Studio');
  });

  it('offers to move the scope to where the conversation lives, and to stop filtering', () => {
    scope.isVisible = () => false;
    render(<ChatScopeNotice />);

    fireEvent.click(screen.getByRole('button', { name: /Show AI Clips/ }));
    expect(scope.setScopeId).toHaveBeenCalledWith('project-aiclip');

    fireEvent.click(screen.getByRole('button', { name: 'All projects' }));
    expect(scope.setScopeId).toHaveBeenCalledWith('');
  });

  it('stays out of the way when nothing is scoped', () => {
    scope.scopeId = '';
    scope.isVisible = () => false;
    render(<ChatScopeNotice />);

    expect(screen.queryByTestId('chat-scope-notice')).toBeNull();
  });
});
