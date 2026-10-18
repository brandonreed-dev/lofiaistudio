import { useEffect } from 'react';
import { isEditableTarget } from '@/lib/keyboard';
import type { VideoPanelTab } from '../types';

export interface VideoHotkeyHandlers {
  tab: VideoPanelTab;
  isGenerating: boolean;
  /** Ctrl/Cmd+Enter — generate with the current prompt. */
  onGenerate: () => void;
  /** Ctrl/Cmd+S — open the Save Template dialog. */
  onSaveTemplate: () => void;
  /** `/` — focus the prompt box. */
  onFocusPrompt: () => void;
  /** Escape — close the topmost overlay this panel owns. */
  onEscape: () => void;
}

/**
 * The Video panel's keyboard shortcuts, in one place so the root stays a thin
 * orchestrator.
 *
 * Ctrl/Cmd+Enter and Ctrl/Cmd+S are checked before the editable-target guard —
 * the composer is a textarea, and "generate from the prompt box" is the whole
 * point of the shortcut. Escape is handled first and without the modifier check
 * so it still closes the lightbox or the parameters rail while a field has focus;
 * ownership follows the panel convention (topmost overlay first).
 */
export function useVideoHotkeys({
  tab,
  isGenerating,
  onGenerate,
  onSaveTemplate,
  onFocusPrompt,
  onEscape,
}: VideoHotkeyHandlers): void {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const isMod = event.ctrlKey || event.metaKey;
      if (!isMod && event.key === 'Escape') {
        onEscape();
        return;
      }
      if (isMod) {
        if (event.key === 'Enter') {
          event.preventDefault();
          if (tab === 'generator' && !isGenerating) onGenerate();
        } else if (event.key === 's') {
          event.preventDefault();
          if (tab === 'generator') onSaveTemplate();
        }
        return;
      }
      if (isEditableTarget(event.target) || event.altKey) return;

      if (event.key === '/') {
        event.preventDefault();
        if (tab === 'generator') onFocusPrompt();
      }
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [tab, isGenerating, onGenerate, onSaveTemplate, onFocusPrompt, onEscape]);
}
