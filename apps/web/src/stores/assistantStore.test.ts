import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from './shared';
import { installMemoryStorage } from './shared/testStorage';

installMemoryStorage();

/**
 * The assistant dock's view store.
 *
 * Two properties carry it: what the user set survives a reload, and a stored value the dock can no
 * longer render falls back instead of leaving an empty panel. The session id persists on its own key
 * because it is not part of the view — it names a conversation the server owns.
 */

/** A freshly evaluated module, so each test's `localStorage` is the one it seeds. */
async function loadStore() {
  vi.resetModules();
  const { useAssistantStore } = await import('./assistantStore');
  return useAssistantStore;
}

describe('assistantStore', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('starts closed, docked, on the assistant tab, with no agent or session', async () => {
    const store = await loadStore();

    expect(store.getState()).toMatchObject({
      open: false,
      dockMode: 'dock',
      width: 420,
      tab: 'chat',
      agentId: null,
      sessionId: null,
    });
  });

  it('persists the view and restores it on the next load', async () => {
    const store = await loadStore();
    store.getState().setOpen(true);
    store.getState().setDockMode('full');
    store.getState().setTab('recent');
    store.getState().setAgentId('agent-jayne');
    store.getState().setWidth(520);

    const reloaded = await loadStore();

    expect(reloaded.getState()).toMatchObject({
      open: true,
      dockMode: 'full',
      tab: 'recent',
      agentId: 'agent-jayne',
      width: 520,
    });
  });

  it('keeps the session id on its own key, apart from the view', async () => {
    const store = await loadStore();
    store.getState().setSessionId('session-1');

    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.assistant.sessionId) as string)).toBe('session-1');
    // The view blob must not carry it: the session is server state the dock only points at.
    expect(JSON.stringify(JSON.parse(localStorage.getItem(STORAGE_KEYS.assistant.view) as string))).not.toContain(
      'session-1',
    );
    expect((await loadStore()).getState().sessionId).toBe('session-1');
  });

  it('clamps a width set by a drag', async () => {
    const store = await loadStore();

    store.getState().setWidth(10);
    expect(store.getState().width).toBe(340);

    store.getState().setWidth(5000);
    expect(store.getState().width).toBe(720);
  });

  it('falls back when the stored view names a tab that no longer exists', async () => {
    // A dock that restored a retired tab would otherwise render nothing.
    localStorage.setItem(
      STORAGE_KEYS.assistant.view,
      JSON.stringify({ open: true, tab: 'threads', dockMode: 'sideways', width: 'wide', agentId: 42 }),
    );

    const store = await loadStore();

    expect(store.getState()).toMatchObject({ open: true, tab: 'chat', dockMode: 'dock', width: 420, agentId: null });
  });

  it('keeps page context on unless it was explicitly turned off', async () => {
    expect((await loadStore()).getState().usePageContext).toBe(true);

    localStorage.setItem(STORAGE_KEYS.assistant.view, JSON.stringify({ usePageContext: false }));
    expect((await loadStore()).getState().usePageContext).toBe(false);

    // A string is not a stored boolean: `"false"` can neither turn the context on nor off by accident.
    localStorage.setItem(STORAGE_KEYS.assistant.view, JSON.stringify({ usePageContext: 'false' }));
    expect((await loadStore()).getState().usePageContext).toBe(true);
  });

  it('toggles open and closed', async () => {
    const store = await loadStore();

    store.getState().toggle();
    expect(store.getState().open).toBe(true);
    store.getState().toggle();
    expect(store.getState().open).toBe(false);
  });
});
