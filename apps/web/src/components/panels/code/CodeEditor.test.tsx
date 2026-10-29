import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { CodeEditor, type CodeEditorHandle } from './CodeEditor';

/**
 * The CodeMirror host.
 *
 * Deliberately not mocked: the point of these assertions is that the real editor is wired up — the
 * document lands in the DOM, the cursor is reported to the store, `Mod-s` reaches `onSave`, and one
 * `EditorView` keeps per-buffer state so undo and selection survive a tab switch.
 *
 * The path is a `.txt` file on purpose: the language grammar is loaded lazily per extension, and this
 * suite is not about shiki/CodeMirror's parsers.
 */
function renderEditor(overrides: Partial<Parameters<typeof CodeEditor>[0]> = {}) {
  const onChange = vi.fn();
  const onCursor = vi.fn();
  const onSave = vi.fn();
  const ref = createRef<CodeEditorHandle>();
  const props = {
    bufferKey: 'main',
    value: 'line one\nline two',
    path: 'notes.txt',
    isDark: true,
    fontSize: 13,
    onChange,
    onCursor,
    onSave,
    ...overrides,
  };
  const view = render(<CodeEditor ref={ref} {...props} />);
  return { ref, view, props, onChange, onCursor, onSave };
}

function content(): HTMLElement {
  const node = document.querySelector('.cm-content');
  if (!node) throw new Error('the editor did not mount');
  return node as HTMLElement;
}

describe('CodeEditor', () => {
  it('mounts the document and reports the starting cursor', () => {
    const { onCursor } = renderEditor();

    expect(content().textContent).toContain('line one');
    expect(content().textContent).toContain('line two');
    expect(onCursor).toHaveBeenCalledWith(1, 1, 0);
  });

  it('saves through the editor\u2019s own keymap', () => {
    const { onSave } = renderEditor();

    fireEvent.keyDown(content(), { key: 's', code: 'KeyS', ctrlKey: true });

    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('reports the caret when goToLine moves it', () => {
    const { ref, onCursor } = renderEditor();
    onCursor.mockClear();

    ref.current?.goToLine(2);

    expect(onCursor).toHaveBeenCalledWith(2, 1, 0);
  });

  it('clamps goToLine to the document, so a stale problem cannot scroll past the end', () => {
    const { ref, onCursor } = renderEditor();
    onCursor.mockClear();

    ref.current?.goToLine(999);
    expect(onCursor).toHaveBeenCalledWith(2, 1, 0);

    ref.current?.goToLine(-4);
    expect(onCursor).toHaveBeenLastCalledWith(1, 1, 0);
  });

  it('focuses the editor on request', () => {
    const { ref } = renderEditor();

    ref.current?.focus();

    expect(content().contains(document.activeElement) || document.activeElement === content()).toBe(true);
  });

  it('opens CodeMirror\u2019s search panel without throwing', () => {
    const { ref } = renderEditor();

    expect(() => ref.current?.openSearch()).not.toThrow();
  });

  it('adopts an external rewrite of the same buffer', () => {
    const { view, props } = renderEditor();

    view.rerender(<CodeEditor {...props} value="replaced" />);

    expect(content().textContent).toContain('replaced');
  });

  it('keeps the outgoing buffer\u2019s state when another one is opened', () => {
    const { view, props } = renderEditor();

    view.rerender(<CodeEditor {...props} bufferKey="other" value="second buffer" />);
    expect(content().textContent).toContain('second buffer');

    view.rerender(<CodeEditor {...props} bufferKey="main" />);
    expect(content().textContent).toContain('line one');
    expect(content().textContent).not.toContain('second buffer');
  });

  it('takes a theme change without rebuilding the document', () => {
    const { view, props } = renderEditor();

    view.rerender(<CodeEditor {...props} isDark={false} fontSize={17} />);

    expect(content().textContent).toContain('line one');
  });

  it('tears the view down on unmount', () => {
    const { view } = renderEditor();

    view.unmount();

    expect(document.querySelector('.cm-content')).toBeNull();
  });
});
