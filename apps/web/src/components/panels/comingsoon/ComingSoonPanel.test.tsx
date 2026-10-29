import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ComingSoonPanel } from './ComingSoonPanel';

/**
 * The placeholder the four unbuilt routes share.
 *
 * Its title ladder is the whole component: an explicit `title` wins, then the view the URL names, and
 * only then the generic label — so `/reports` reads "Reports" rather than "Coming Soon" four times.
 */
function renderAt(path: string, props: { title?: string } = {}) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ComingSoonPanel {...props} />
    </MemoryRouter>,
  );
}

describe('ComingSoonPanel', () => {
  it('names the view the URL points at', () => {
    renderAt('/reports');

    expect(screen.getByText('Reports')).toBeTruthy();
    expect(screen.getByText('This section is under construction. Check back soon!')).toBeTruthy();
  });

  it('prefers an explicit title over the URL', () => {
    renderAt('/posts', { title: 'Draft posts' });

    expect(screen.getByText('Draft posts')).toBeTruthy();
  });

  it('falls back to the generic label on the dashboard, which is not a placeholder', () => {
    renderAt('/dashboard');

    // The header and the card body both say it — pinning both is what catches a header that
    // quietly started reading "Dashboard" on a panel that is not a dashboard.
    expect(screen.getAllByText('Coming Soon')).toHaveLength(2);
  });

  it('falls back to the generic label for a URL that names no view', () => {
    renderAt('/not-a-view');

    expect(screen.getAllByText('Coming Soon')).toHaveLength(2);
  });
});
