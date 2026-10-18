import { useEffect } from 'react';
import { isEditableTarget } from '@/lib/keyboard';

export interface ImageHotkeyHandlers {
  /** Ctrl/Cmd+Enter — generate with the current prompt. */
  onGenerate: () => void;
  /** `/` — focus the prompt box. */
  onFocusPrompt: () => void;
  /** Escape — close the topmost overlay this panel owns. */
  onEscape: () => void;
}

/**
 * The Image panel's keyboard shortcuts, in one place so the root stays a thin
 * orchestrator.
 *
 * Ctrl/Cmd+Enter is checked before the editable-target guard — the composer is a
 * textarea, and "generate from the prompt box" is the whole point of the
 * shortcut. Escape is likewise handled while a field has focus so it can close
 * the lightbox; ownership follows the panel convention (topmost overlay first).
 */
export function useImageHotkeys({ onGenerate, onFocusPrompt, onEscape }: ImageHotkeyHandlers): void {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        onGenerate();
        return;
      }
      if (event.key === 'Escape') {
        onEscape();
        return;
      }
      if (isEditableTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;

      if (event.key === '/') {
        event.preventDefault();
        onFocusPrompt();
      }
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onEscape, onFocusPrompt, onGenerate]);
}
