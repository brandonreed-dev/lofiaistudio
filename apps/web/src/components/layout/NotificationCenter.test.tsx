import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router-dom';
import { NotificationCenter } from './NotificationCenter';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { axeViolations, describeViolations } from '@/test/axe';

installMemoryStorage();

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{location.pathname}</span>;
}

function mount() {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <>
            <NotificationCenter />
            <LocationProbe />
          </>
        ),
      },
      { path: '/activity', element: <LocationProbe /> },
    ],
    { initialEntries: ['/'] },
  );
  return render(<RouterProvider router={router} />);
}

function openMenu() {
  fireEvent.keyDown(screen.getByRole('button', { name: /Notifications/ }), { key: 'ArrowDown' });
}

describe('NotificationCenter', () => {
  beforeEach(() => {
    useOrchestrationStore.setState({ notifications: [] });
  });

  it('shows a red dot only while there are unread notifications', async () => {
    useOrchestrationStore.setState({
      notifications: [
        { id: 'n1', message: 'Workflow saved', tone: 'success', createdAt: new Date().toISOString(), read: false },
      ],
    });
    mount();

    expect(screen.getByTestId('notification-dot')).toBeTruthy();
    openMenu();

    // Opening marks them read, so the dot goes away.
    await waitFor(() => expect(screen.queryByTestId('notification-dot')).toBeNull());
    expect(screen.getByText('Workflow saved')).toBeTruthy();
  });

  it('lists the recent messages and clears them', async () => {
    useOrchestrationStore.setState({
      notifications: [
        { id: 'n1', message: 'First', tone: 'info', createdAt: new Date().toISOString(), read: true },
        { id: 'n2', message: 'Second', tone: 'warning', createdAt: new Date().toISOString(), read: true },
      ],
    });
    mount();
    openMenu();

    expect(await screen.findByText('First')).toBeTruthy();
    expect(screen.getByText('Second')).toBeTruthy();

    fireEvent.click(screen.getByRole('menuitem', { name: /Clear notifications/ }));

    await waitFor(() => expect(screen.queryByText('First')).toBeNull());
    expect(useOrchestrationStore.getState().notifications).toEqual([]);
  });

  it('links to the activity log', async () => {
    useOrchestrationStore.setState({
      notifications: [
        { id: 'n1', message: 'Something happened', tone: 'info', createdAt: new Date().toISOString(), read: true },
      ],
    });
    mount();
    openMenu();

    fireEvent.click(await screen.findByText('View the activity log'));

    await waitFor(() => expect(screen.getAllByTestId('location')[0]?.textContent).toBe('/activity'));
  });

  it('has no axe violations with the menu open', async () => {
    useOrchestrationStore.setState({
      notifications: [
        { id: 'n1', message: 'Something happened', tone: 'info', createdAt: new Date().toISOString(), read: false },
      ],
    });
    mount();
    openMenu();

    await screen.findByText('Something happened');
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
