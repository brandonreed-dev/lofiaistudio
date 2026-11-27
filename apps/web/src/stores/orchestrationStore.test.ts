import { beforeEach, describe, expect, it } from 'vitest';
import { useOrchestrationStore } from './orchestrationStore';

/**
 * The drawer's open state is the panel-editor contract: which entity, and which
 * tab. `openDrawer` is called by ~10 call sites, so its defaults are asserted
 * directly rather than through a panel.
 */
beforeEach(() => {
  useOrchestrationStore.setState({
    drawerKind: null,
    drawerEntityId: null,
    drawerTab: 'overview',
    toasts: [],
    notifications: [],
  });
});

describe('orchestration drawer state', () => {
  it('opens an existing entity on its first tab', () => {
    useOrchestrationStore.getState().openDrawer('agent', 'a1');
    const state = useOrchestrationStore.getState();
    expect(state.drawerKind).toBe('agent');
    expect(state.drawerEntityId).toBe('a1');
    expect(state.drawerTab).toBe('overview');
  });

  it('opens the editor when there is no entity to show', () => {
    useOrchestrationStore.getState().openDrawer('agent');
    expect(useOrchestrationStore.getState().drawerTab).toBe('configure');
  });

  it('honours an explicit tab, so Edit lands on the form', () => {
    useOrchestrationStore.getState().openDrawer('agent', 'a1', 'configure');
    expect(useOrchestrationStore.getState().drawerTab).toBe('configure');
  });

  it('switches tab without closing the drawer', () => {
    useOrchestrationStore.getState().openDrawer('agent', 'a1');
    useOrchestrationStore.getState().setDrawerTab('runs');
    const state = useOrchestrationStore.getState();
    expect(state.drawerTab).toBe('runs');
    expect(state.drawerEntityId).toBe('a1');
  });

  it('closes the drawer and resets the tab', () => {
    useOrchestrationStore.getState().openDrawer('agent', 'a1', 'runs');
    useOrchestrationStore.getState().closeDrawer();
    const state = useOrchestrationStore.getState();
    expect(state.drawerKind).toBeNull();
    expect(state.drawerEntityId).toBeNull();
    expect(state.drawerTab).toBe('overview');
  });
});

describe('notifications', () => {
  it('keeps a toast as an unread notification and marks it read on open', () => {
    useOrchestrationStore.getState().pushToast('Saved');

    const [notification] = useOrchestrationStore.getState().notifications;
    expect(notification?.message).toBe('Saved');
    expect(notification?.read).toBe(false);
    expect(useOrchestrationStore.getState().toasts).toHaveLength(1);

    useOrchestrationStore.getState().markNotificationsRead();
    expect(useOrchestrationStore.getState().notifications.every((entry) => entry.read)).toBe(true);
  });

  it('caps the history and can clear it', () => {
    for (let index = 0; index < 55; index += 1) {
      useOrchestrationStore.getState().pushToast(`Message ${index}`);
    }

    expect(useOrchestrationStore.getState().notifications).toHaveLength(50);
    useOrchestrationStore.getState().clearNotifications();
    expect(useOrchestrationStore.getState().notifications).toEqual([]);
  });
});
