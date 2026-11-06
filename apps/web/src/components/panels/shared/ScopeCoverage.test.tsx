import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ScopeCoverage } from './ScopeCoverage';

/**
 * The coverage caption.
 *
 * Two opposite misreadings it exists to prevent: a bare count that looks studio-wide when it is one
 * project's, and a scoped figure that looks like *less happened* when the truth is that some rows
 * predate attribution. So the assertions are about the sentence, not the layout.
 */
describe('ScopeCoverage', () => {
  it('states the fraction it drew, not just the number', () => {
    render(<ScopeCoverage scopeLabel="LoFi AI Studio" inScope={12} unattributed={0} total={40} />);

    const caption = screen.getByTestId('scope-coverage');
    expect(caption.textContent).toContain('12');
    expect(caption.textContent).toContain('40');
    expect(caption.textContent).toContain('LoFi AI Studio');
    // Nothing predates attribution, so there is no Internal note to add.
    expect(caption.textContent).not.toContain('Internal');
  });

  it('names the rows that predate attribution, and says where they still are', () => {
    render(<ScopeCoverage scopeLabel="AI Clips" inScope={2} unattributed={7} total={9} />);

    const caption = screen.getByTestId('scope-coverage').textContent ?? '';
    expect(caption).toContain('7 of 9');
    expect(caption).toContain('Internal');
    expect(caption).toContain('All projects');
  });

  it('renders nothing when the window is empty', () => {
    // A caption over an empty window is noise; the panel's own empty state already explains it.
    const { container } = render(<ScopeCoverage scopeLabel="AI Clips" inScope={0} unattributed={0} total={0} />);

    expect(container.textContent).toBe('');
  });
});
