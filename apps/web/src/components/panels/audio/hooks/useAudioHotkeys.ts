import { useEffect } from 'react';
import type { AudioMode } from '@/stores/audioStore';
import type { AudioPanelTab } from '../types';

export interface AudioHotkeysOptions {
  tab: AudioPanelTab;
  mode: AudioMode;
  isProcessing: boolean;
  hasResults: boolean;
  /** Ctrl/Cmd+Enter — run transcription or synthesis for the active mode. */
  onRun: () => void;
  /** Ctrl/Cmd+S — open the Save Template dialog (generator tab only). */
  onSaveTemplate: () => void;
  /** Escape — close the topmost overlay (handled by the panel). */
  onEscape: () => void;
  setTab: (tab: AudioPanelTab) => void;
}

/** Panel-level keyboard shortcuts. Mount once from the panel root. */
export function useAudioHotkeys({
  tab,
  mode,
  isProcessing,
  hasResults,
  onRun,
  onSaveTemplate,
  onEscape,
  setTab,
}: AudioHotkeysOptions) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isMod = e.ctrlKey || e.metaKey;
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
        if (tab === 'generator' && hasResults) onSaveTemplate();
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
  }, [tab, mode, isProcessing, hasResults, onRun, onSaveTemplate, onEscape, setTab]);
}
