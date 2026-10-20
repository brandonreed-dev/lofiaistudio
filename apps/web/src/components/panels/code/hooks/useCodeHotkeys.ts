import { useEffect } from 'react';
import type { RefObject } from 'react';
import type { CodeEditorHandle } from '../CodeEditor';

export interface CodeHotkeyHandlers {
  /** Ctrl/Cmd+P — the Quick open palette. */
  onQuickOpen: () => void;
  /** Ctrl/Cmd+S — save the active buffer. */
  onSave: () => void;
  /** Escape — close the topmost overlay this panel owns. */
  onEscape: () => void;
  /** The editor, so Find can focus it before opening CodeMirror's panel. */
  editorRef: RefObject<CodeEditorHandle>;
}

/**
 * The Code panel's document-level shortcuts.
 *
 * Two of them already exist inside CodeMirror (`Mod-s` saves, `Mod-f` opens its search
 * panel) but only while the editor has focus, and both are also useful from the
 * explorer or the tab strip. The editor's own binding calls `preventDefault`, so
 * bailing out on `defaultPrevented` is what stops a save from running twice when the
 * editor *does* have focus.
 *
 * Ctrl+P is the browser's print dialog, hence the `preventDefault` here.
 */
export function useCodeHotkeys({ onQuickOpen, onSave, onEscape, editorRef }: CodeHotkeyHandlers): void {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onEscape();
        return;
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.defaultPrevented) return;

      const key = event.key.toLowerCase();
      if (key === 'p') {
        event.preventDefault();
        onQuickOpen();
        return;
      }
      if (key === 's') {
        event.preventDefault();
        onSave();
        return;
      }
      if (key === 'f') {
        event.preventDefault();
        editorRef.current?.focus();
        editorRef.current?.openSearch();
      }
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onQuickOpen, onSave, onEscape, editorRef]);
}
