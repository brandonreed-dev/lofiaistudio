import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router-dom';
import { OnboardingWizard } from './OnboardingWizard';
import { axeViolations, describeViolations } from '@/test/axe';

function LocationProbe() {
  return <span data-testid="location">{useLocation().pathname}</span>;
}

function mount(onClose = vi.fn()) {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <>
            <OnboardingWizard onClose={onClose} />
            <LocationProbe />
          </>
        ),
      },
      { path: '/servers', element: <LocationProbe /> },
    ],
    { initialEntries: ['/'] },
  );
  render(<RouterProvider router={router} />);
  return onClose;
}

describe('OnboardingWizard', () => {
  it('walks through the steps and finishes', () => {
    const onClose = mount();

    expect(screen.getByText('Welcome to LoFi AI Studio')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(screen.getByText('Connect a local runtime')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(screen.getByText('Make your first thing')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Finish/ }));

    expect(onClose).toHaveBeenCalled();
  });

  it('opens the place a step is about and closes the tour', () => {
    const onClose = mount();

    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    fireEvent.click(screen.getByRole('button', { name: /Open Servers/ }));

    expect(onClose).toHaveBeenCalled();
    expect(screen.getByTestId('location').textContent).toBe('/servers');
  });

  it('can be skipped', () => {
    const onClose = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('has no accessibility violations', async () => {
    mount();
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
