import { useEffect } from 'react';
import type { AudioPanelTab } from '../types';

export interface AudioHotkeysOptions {
  tab: AudioPanelTab;
  isProcessing: boolean;
  /** Ctrl/Cmd+Enter — run transcription or synthesis for the active mode. */
  onRun: () => void;
  /** Ctrl/Cmd+S — open the Save Template dialog. */
  onSaveTemplate: () => void;
  /** Escape — close the topmost overlay (handled by the panel). */
  onEscape: () => void;
  setTab: (tab: AudioPanelTab) => void;
}

/**
 * Panel-level keyboard shortcuts. Mount once from the panel root.
 *
 * `1`/`2`/`3` jump between the tabs in their on-screen order, and Ctrl/Cmd+S
 * opens Save Template whenever the generator is showing — the dialog captures the
 * current parameters and model selection, which always exist, so it no longer
 * waits for a result before it will open.
 */
export function useAudioHotkeys({ tab, isProcessing, onRun, onSaveTemplate, onEscape, setTab }: AudioHotkeysOptions) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isMod = e.ctrlKey || e.metaKey;
      // Escape first, and without the modifier check, so it still closes the
      // topmost overlay while a text field has focus.
      if (!isMod && e.key === 'Escape') {
        onEscape();
        return;
      }
      if (!isMod) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        if (tab === 'generator' && !isProcessing) onRun();
      } else if (e.key === 's') {
        e.preventDefault();
        if (tab === 'generator') onSaveTemplate();
      } else if (e.key === '1') {
        e.preventDefault();
        setTab('generator');
      } else if (e.key === '2') {
        e.preventDefault();
        setTab('history');
      } else if (e.key === '3') {
        e.preventDefault();
        setTab('templates');
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [tab, isProcessing, onRun, onSaveTemplate, onEscape, setTab]);
}
