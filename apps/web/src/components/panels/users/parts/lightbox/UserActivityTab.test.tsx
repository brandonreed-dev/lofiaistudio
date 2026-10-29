import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ActivityEvent } from '@lofiaistudio/shared';
import { UserActivityTab } from './UserActivityTab';

/**
 * The activity tab.
 *
 * It reads the rows the Audit tab already fetched (filtered by user in the panel), so the only
 * behaviour to pin is the empty state and the 20-row cap — a long-lived account would otherwise
 * render its whole history inside a lightbox.
 */
function event(index: number, overrides: Partial<ActivityEvent> = {}): ActivityEvent {
  return {
    id: `e${index}`,
    type: 'chat',
    title: 'Chat',
    message: `message ${index}`,
    tone: 'info',
    createdAt: '2026-10-15T09:00:00.000Z',
    ...overrides,
  } as ActivityEvent;
}

describe('UserActivityTab', () => {
  it('says nothing has been recorded rather than showing an empty list', () => {
    render(<UserActivityTab activity={[]} />);

    expect(screen.getByText('No recorded activity')).toBeTruthy();
    expect(screen.getByText('Nothing in the log names this account yet.')).toBeTruthy();
  });

  it('shows the title, the message and when it happened', () => {
    render(<UserActivityTab activity={[event(1, { title: 'Workflow run', message: 'Nightly export completed' })]} />);

    expect(screen.getByText('Workflow run')).toBeTruthy();
    expect(screen.getByText('Nightly export completed')).toBeTruthy();
    expect(screen.getByText(new Date('2026-10-15T09:00:00.000Z').toLocaleString())).toBeTruthy();
  });

  it('caps the list at the newest twenty rows', () => {
    render(<UserActivityTab activity={Array.from({ length: 25 }, (_, index) => event(index))} />);

    expect(screen.getByText('message 0')).toBeTruthy();
    expect(screen.getByText('message 19')).toBeTruthy();
    expect(screen.queryByText('message 20')).toBeNull();
  });
});
