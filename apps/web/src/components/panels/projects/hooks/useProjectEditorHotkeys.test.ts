import { describe, expect, it, vi } from 'vitest';
import { fireEvent, renderHook } from '@testing-library/react';
import { useProjectEditorHotkeys } from './useProjectEditorHotkeys';

/**
 * The project editor's keyboard contract — the workflow editor's without the run shortcut.
 *
 * These two hooks are deliberately separate files (one per editor), so the same rules are pinned
 * twice: a shared test would let one drift while the other kept passing.
 */
function setup(overrides: Partial<Parameters<typeof useProjectEditorHotkeys>[0]> = {}) {
  const handlers = {
    onAdd: vi.fn(),
    onFit: vi.fn(),
    onDelete: vi.fn(),
    onSave: vi.fn(),
    onEscape: vi.fn(),
    overlayOpen: false,
  };
  const view = renderHook(() => useProjectEditorHotkeys({ ...handlers, ...overrides }));
  return { ...handlers, view };
}

describe('useProjectEditorHotkeys', () => {
  it('saves on Cmd+S and Ctrl+S', () => {
    const { onSave } = setup();

    fireEvent.keyDown(document, { key: 's', metaKey: true });
    fireEvent.keyDown(document, { key: 's', ctrlKey: true });

    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it('opens the resource picker on Tab, removes on Delete, fits on f', () => {
    const { onAdd, onDelete, onFit } = setup();

    fireEvent.keyDown(document, { key: 'Tab' });
    fireEvent.keyDown(document, { key: 'Delete' });
    fireEvent.keyDown(document, { key: 'f' });

    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onFit).toHaveBeenCalledTimes(1);
  });

  it('does nothing destructive while a field has focus', () => {
    const { onAdd, onDelete, onFit } = setup();
    const textarea = document.createElement('textarea');
    document.body.appendChild(textarea);

    for (const key of ['Tab', 'Backspace', 'f']) fireEvent.keyDown(textarea, { key });

    expect(onAdd).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
    expect(onFit).not.toHaveBeenCalled();
    textarea.remove();
  });

  it('gives Escape to the overlay, never to a bare canvas', () => {
    const closed = setup();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(closed.onEscape).not.toHaveBeenCalled();
    closed.view.unmount();

    const open = setup({ overlayOpen: true });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(open.onEscape).toHaveBeenCalledTimes(1);
  });

  it('ignores Alt-modified keys and stops listening after unmount', () => {
    const { onAdd, onSave, view } = setup();

    fireEvent.keyDown(document, { key: 'Tab', altKey: true });
    expect(onAdd).not.toHaveBeenCalled();

    view.unmount();
    fireEvent.keyDown(document, { key: 's', metaKey: true });
    expect(onSave).not.toHaveBeenCalled();
  });
});
