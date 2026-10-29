import { describe, expect, it, vi } from 'vitest';
import { fireEvent, renderHook } from '@testing-library/react';
import { useWorkflowHotkeys } from './useWorkflowHotkeys';

/**
 * The editor's keyboard contract.
 *
 * Two rules matter more than the individual keys: a keystroke inside a text field belongs to the
 * field (otherwise backspacing in the node-name input deletes the node), and Escape belongs to
 * whatever overlay is open before it belongs to the canvas.
 */
function setup(overrides: Partial<Parameters<typeof useWorkflowHotkeys>[0]> = {}) {
  const handlers = {
    onAdd: vi.fn(),
    onFit: vi.fn(),
    onDelete: vi.fn(),
    onRun: vi.fn(),
    onSave: vi.fn(),
    onEscape: vi.fn(),
    overlayOpen: false,
  };
  const view = renderHook(() => useWorkflowHotkeys({ ...handlers, ...overrides }));
  return { ...handlers, view };
}

describe('useWorkflowHotkeys', () => {
  it('saves on Cmd+S and Ctrl+S, and never lets the browser do it', () => {
    const { onSave } = setup();

    const meta = fireEvent.keyDown(document, { key: 's', metaKey: true });
    const ctrl = fireEvent.keyDown(document, { key: 's', ctrlKey: true });

    expect(onSave).toHaveBeenCalledTimes(2);
    // `false` is what `fireEvent` returns when a handler called preventDefault.
    expect(meta).toBe(false);
    expect(ctrl).toBe(false);
  });

  it('runs on Cmd+Enter', () => {
    const { onRun } = setup();

    fireEvent.keyDown(document, { key: 'Enter', metaKey: true });

    expect(onRun).toHaveBeenCalledTimes(1);
  });

  it('opens the node picker on Tab and removes on Delete/Backspace', () => {
    const { onAdd, onDelete } = setup();

    fireEvent.keyDown(document, { key: 'Tab' });
    fireEvent.keyDown(document, { key: 'Delete' });
    fireEvent.keyDown(document, { key: 'Backspace' });

    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(2);
  });

  it('fits the graph on f', () => {
    const { onFit } = setup();

    fireEvent.keyDown(document, { key: 'f' });

    expect(onFit).toHaveBeenCalledTimes(1);
  });

  it('leaves every key alone while a text field has focus', () => {
    const { onAdd, onDelete, onFit, onEscape } = setup({ overlayOpen: true });
    const input = document.createElement('input');
    document.body.appendChild(input);

    for (const key of ['Tab', 'Delete', 'Backspace', 'f', 'Escape']) {
      fireEvent.keyDown(input, { key });
    }

    expect(onAdd).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
    expect(onFit).not.toHaveBeenCalled();
    expect(onEscape).not.toHaveBeenCalled();
    input.remove();
  });

  it('gives Escape to the open overlay only', () => {
    const closed = setup();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(closed.onEscape).not.toHaveBeenCalled();
    closed.view.unmount();

    const open = setup({ overlayOpen: true });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(open.onEscape).toHaveBeenCalledTimes(1);
  });

  it('ignores shortcuts while Alt is held, and unrelated keys', () => {
    const { onAdd, onDelete, onFit } = setup();

    fireEvent.keyDown(document, { key: 'Tab', altKey: true });
    fireEvent.keyDown(document, { key: 'f', altKey: true });
    fireEvent.keyDown(document, { key: 'x' });

    expect(onAdd).not.toHaveBeenCalled();
    expect(onFit).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('stops listening once the editor is gone', () => {
    const { onSave, view } = setup();
    view.unmount();

    fireEvent.keyDown(document, { key: 's', metaKey: true });

    expect(onSave).not.toHaveBeenCalled();
  });
});
