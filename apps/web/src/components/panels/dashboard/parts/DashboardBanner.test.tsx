import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { DashboardSummary } from '@lofiaistudio/shared';
import { DashboardBanner } from './DashboardBanner';
import { useAppStore } from '@/stores/appStore';

/**
 * The local-first banner.
 *
 * The claim has to be derived: the panel may not say "no automatic cloud fallback" while the app is
 * routing to a cloud provider, and the runtime count comes from the summary rather than a literal.
 */
function summary(connected: number, total: number): DashboardSummary {
  return { runtimes: { connected, total } } as DashboardSummary;
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="path">{location.pathname}</div>;
}

function setup(props: { summary?: DashboardSummary | undefined } = {}) {
  return render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <DashboardBanner {...props} />
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useAppStore.setState({ executionMode: 'local' });
});

describe('DashboardBanner', () => {
  it('describes local mode with the real runtime counts', () => {
    setup({ summary: summary(2, 4) });

    expect(screen.getByText('Local-first mode active.')).toBeTruthy();
    expect(screen.getByText(/2\/4 runtimes online\. No automatic cloud fallback\./)).toBeTruthy();
  });

  it('says it is still checking when there is no summary yet', () => {
    setup();

    expect(screen.getByText(/Checking runtimes…/)).toBeTruthy();
  });

  it('replaces the claim, not just the wording, in cloud burst mode', () => {
    useAppStore.setState({ executionMode: 'cloud' });
    setup({ summary: summary(1, 3) });

    expect(screen.getByText('Cloud burst mode active.')).toBeTruthy();
    expect(screen.getByText('Routing inference through the configured cloud providers.')).toBeTruthy();
    expect(screen.queryByText(/No automatic cloud fallback/)).toBeNull();
  });

  it('opens the Runtime hub', () => {
    setup({ summary: summary(4, 4) });

    fireEvent.click(screen.getByText('Runtime hub →'));

    expect(screen.getByTestId('path').textContent).toBe('/servers');
  });
});
