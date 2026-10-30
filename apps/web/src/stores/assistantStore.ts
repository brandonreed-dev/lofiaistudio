import { create } from 'zustand';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import { STORAGE_KEYS } from './shared';
import { clampDockWidth, DEFAULT_ASSISTANT_VIEW, parseAssistantView } from '@/components/assistant/assistantHelpers';
import type { AssistantDockMode, AssistantTab, AssistantViewState } from '@/components/assistant/types';

/**
 * The assistant dock's view state (`docs/refactor/12-assistant-sprint.md`).
 *
 * Only what **crosses a component boundary** lives here: the root, the top-bar trigger and the tab
 * strip read the same fields. The conversation itself is a real `ChatSession` in `chatStore`
 * (decision D1), and the model/parameters are the app-wide ones in `modelStore` — the dock has no
 * private copy of either, which is what the retired `ChatBox` got wrong.
 *
 * Everything restored is re-validated (`parseAssistantView`), so a stale tab or a width from an older
 * layout falls back instead of rendering nothing.
 */

interface AssistantState extends AssistantViewState {
  /** The conversation the dock shows — a `ChatSession` id, resolved by `useAssistantSession`. */
  sessionId: string | null;

  setOpen: (open: boolean) => void;
  toggle: () => void;
  setDockMode: (mode: AssistantDockMode) => void;
  setWidth: (width: number) => void;
  setTab: (tab: AssistantTab) => void;
  setAgentId: (agentId: string | null) => void;
  setSessionId: (sessionId: string | null) => void;
  setUsePageContext: (enabled: boolean) => void;
  setShowSkills: (show: boolean) => void;
}

/** Persist the restore-able half of the state (never the session's messages). */
function persist(state: AssistantState): void {
  const view: AssistantViewState = {
    open: state.open,
    dockMode: state.dockMode,
    width: state.width,
    tab: state.tab,
    agentId: state.agentId,
    usePageContext: state.usePageContext,
    showSkills: state.showSkills,
  };
  writeJsonStorage(STORAGE_KEYS.assistant.view, view);
}

const restored = parseAssistantView(readJsonStorage<unknown>(STORAGE_KEYS.assistant.view, DEFAULT_ASSISTANT_VIEW));

export const useAssistantStore = create<AssistantState>((set, get) => ({
  ...restored,
  sessionId: (() => {
    const stored = readJsonStorage<unknown>(STORAGE_KEYS.assistant.sessionId, null);
    return typeof stored === 'string' ? stored : null;
  })(),

  setOpen: (open) => {
    set({ open });
    persist(get());
  },
  toggle: () => {
    set((state) => ({ open: !state.open }));
    persist(get());
  },
  setDockMode: (dockMode) => {
    set({ dockMode });
    persist(get());
  },
  setWidth: (width) => {
    set({ width: clampDockWidth(width) });
    persist(get());
  },
  setTab: (tab) => {
    set({ tab });
    persist(get());
  },
  setAgentId: (agentId) => {
    set({ agentId });
    persist(get());
  },
  setSessionId: (sessionId) => {
    set({ sessionId });
    writeJsonStorage(STORAGE_KEYS.assistant.sessionId, sessionId);
  },
  setUsePageContext: (usePageContext) => {
    set({ usePageContext });
    persist(get());
  },
  setShowSkills: (showSkills) => {
    set({ showSkills });
    persist(get());
  },
}));
