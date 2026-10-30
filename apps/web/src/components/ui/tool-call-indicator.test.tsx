import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ToolCallInfo } from '@lofiaistudio/shared';
import { ToolCallIndicator } from './tool-call-indicator';

/**
 * Tests for the tool trace's summary line.
 *
 * The one rule worth pinning: a **skipped** call is not a completed one. The Studio held it and no human
 * allowed it, so a reply that reads "1 completed" after a refusal would be the exact lie the approval gate
 * exists to prevent.
 */
function calls(...statuses: Array<ToolCallInfo['status']>): ToolCallInfo[] {
  return statuses.map((status, index) => ({ id: `c${index}`, name: `tool-${index}`, status }));
}

describe('ToolCallIndicator', () => {
  it('renders nothing without calls', () => {
    const { container } = render(<ToolCallIndicator toolCalls={[]} />);

    expect(container.innerHTML).toBe('');
  });

  it('counts a skip as a skip, not as a completion', () => {
    render(<ToolCallIndicator toolCalls={calls('completed', 'skipped', 'failed')} />);

    expect(screen.getByText('Tools: 1 completed, 1 failed, 1 skipped')).toBeTruthy();
  });

  it('marks the skipped row in the expanded list', () => {
    render(<ToolCallIndicator toolCalls={calls('skipped')} />);

    fireEvent.click(screen.getByRole('button'));

    expect(screen.getByText('tool-0')).toBeTruthy();
    expect(screen.getByText('skipped')).toBeTruthy();
  });
});
