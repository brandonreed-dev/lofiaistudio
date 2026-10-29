import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CodeDiffView } from './CodeDiffView';
import { useCodeStore } from '@/stores/codeStore';
import { MAX_DIFF_LINES } from '../../codeEditorHelpers';

/**
 * The `± Changes` view.
 *
 * It diffs the buffer against its last saved version, and it is honest about the two cases where it
 * cannot: a file past the cap says so rather than showing a coarse approximation that would claim to
 * be complete, and a clean buffer says there is nothing to show rather than rendering an empty pane.
 */
function buffer(overrides: Record<string, unknown> = {}) {
  return {
    id: 'b1',
    path: 'src/app.ts',
    name: 'app.ts',
    content: 'line one\nline two changed',
    savedContent: 'line one\nline two',
    ...overrides,
  };
}

function setup(active: Record<string, unknown> | null) {
  useCodeStore.setState({
    buffers: active ? ([active] as never) : [],
    activeBufferId: active ? 'b1' : null,
  });
  return render(<CodeDiffView />);
}

beforeEach(() => {
  useCodeStore.setState({ buffers: [], activeBufferId: null });
});

describe('CodeDiffView', () => {
  it('renders nothing when no buffer is open', () => {
    const { container } = setup(null);

    expect(container.firstChild).toBeNull();
  });

  it('counts the added and removed lines', () => {
    setup(buffer());

    expect(screen.getByText('1 added · 1 removed · compared with the last saved version')).toBeTruthy();
  });

  it('signs each row and tints only the changed ones', () => {
    const { container } = setup(buffer());
    const rows = Array.from(container.querySelectorAll('.whitespace-pre'));

    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toBe('  line one');
    expect(rows[1]?.textContent).toBe('- line two');
    expect(rows[2]?.textContent).toBe('+ line two changed');
    expect(rows[1]?.className).toContain('var(--red)');
    expect(rows[2]?.className).toContain('var(--green)');
    expect(rows[0]?.className).not.toContain('var(--');
  });

  it('refuses to diff a file past the cap, and says why the marker still helps', () => {
    const big = `${'x\n'.repeat(MAX_DIFF_LINES + 1)}y`;
    setup(buffer({ content: big, savedContent: 'small' }));

    expect(screen.getByText(/too large to diff line by line \(the diff is capped at 1500 lines\)/)).toBeTruthy();
    expect(screen.getByText(/The unsaved marker in the status bar still tells you it has changed\./)).toBeTruthy();
  });

  it('says a clean buffer has no unsaved changes', () => {
    setup(buffer({ content: 'same', savedContent: 'same' }));

    expect(screen.getByText('No unsaved changes in app.ts.')).toBeTruthy();
  });
});
