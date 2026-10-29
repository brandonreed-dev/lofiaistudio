import { beforeEach, describe, expect, it } from 'vitest';
import { useSocialsStore } from './socialsStore';

/**
 * The panel's view state.
 *
 * Small, but it carries two rules that are easy to break and impossible to see in a rendered panel:
 * a reply must **not** carry a stale `postId` (or the composer would think it was editing the item it
 * is answering), and editing an account selects it while connecting one does not.
 */

beforeEach(() => {
  useSocialsStore.setState({
    search: '',
    platform: 'all',
    editor: { open: false },
    composer: { open: false },
  });
});

describe('filters', () => {
  it('writes the search text and the platform', () => {
    useSocialsStore.getState().setSearch('lofi');
    useSocialsStore.getState().setPlatform('bluesky');

    expect(useSocialsStore.getState()).toMatchObject({ search: 'lofi', platform: 'bluesky' });
  });
});

describe('the account editor', () => {
  it('opens empty for a new account, and selected for an existing one', () => {
    useSocialsStore.getState().openEditor();
    // No id: "connect a new one", which is a different form from an edit.
    expect(useSocialsStore.getState().editor).toEqual({ open: true });

    useSocialsStore.getState().openEditor('a1');
    expect(useSocialsStore.getState().editor).toEqual({ open: true, accountId: 'a1' });

    useSocialsStore.getState().closeEditor();
    // The id is dropped on close, so reopening cannot resurrect the last account silently.
    expect(useSocialsStore.getState().editor).toEqual({ open: false });
  });
});

describe('the composer', () => {
  it('opens for a new post, or for one being edited', () => {
    useSocialsStore.getState().openComposer();
    expect(useSocialsStore.getState().composer).toEqual({ open: true });

    useSocialsStore.getState().openComposer('p1');
    expect(useSocialsStore.getState().composer).toEqual({ open: true, postId: 'p1' });
  });

  it('opens a reply with the seed and no post id', () => {
    useSocialsStore.getState().openComposer('p1');
    useSocialsStore.getState().openReply({ accountIds: ['a1'], body: '@priya ' });

    // A reply is a *new* post: a leftover `postId` would make the composer edit the wrong row.
    expect(useSocialsStore.getState().composer).toEqual({
      open: true,
      draft: { accountIds: ['a1'], body: '@priya ' },
    });
  });

  it('closes without keeping the seed', () => {
    useSocialsStore.getState().openReply({ accountIds: ['a1'], body: '@priya ' });
    useSocialsStore.getState().closeComposer();

    expect(useSocialsStore.getState().composer).toEqual({ open: false });
  });
});
