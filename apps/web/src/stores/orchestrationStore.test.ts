import { beforeEach, describe, expect, it } from 'vitest';
import { useOrchestrationStore } from './orchestrationStore';

/**
 * The drawer's open state is the panel-editor contract: which entity, and which
 * tab. `openDrawer` is called by ~10 call sites, so its defaults are asserted
 * directly rather than through a panel.
 */
beforeEach(() => {
  useOrchestrationStore.setState({ drawerKind: null, drawerEntityId: null, drawerTab: 'overview', toasts: [] });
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
