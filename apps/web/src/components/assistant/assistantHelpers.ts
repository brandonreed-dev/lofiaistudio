import type { ChatMessage, ChatSession } from '@lofiaistudio/shared';
import { ASSISTANT_DOCK_MODES, ASSISTANT_SESSION_TAG, ASSISTANT_TABS } from './assistantCatalog';
import type { AssistantDockMode, AssistantTab, AssistantViewState } from './types';

/**
 * Pure logic for the assistant dock: validation of what was restored, the derivations the header and
 * the Recent tab render, and the export payload.
 *
 * Nothing here touches a store or React, so every rule is unit-testable without rendering the dock —
 * the `panel-refactor-pattern.md` rule 5.
 */

/** The dock's width is bounded so a drag cannot make it unusable or hide the page. */
export const ASSISTANT_MIN_WIDTH = 340;
export const ASSISTANT_MAX_WIDTH = 720;
export const ASSISTANT_DEFAULT_WIDTH = 420;

/** How many conversations the Recent tab lists, newest first. */
export const ASSISTANT_RECENT_LIMIT = 20;

/** What the dock looks like before anything is restored. */
export const DEFAULT_ASSISTANT_VIEW: AssistantViewState = {
  open: false,
  dockMode: 'dock',
  width: ASSISTANT_DEFAULT_WIDTH,
  tab: 'chat',
  agentId: null,
  usePageContext: true,
  showSkills: true,
};

/** A persisted width, clamped. A non-numeric value falls back rather than rendering NaN. */
export function clampDockWidth(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return ASSISTANT_DEFAULT_WIDTH;
  return Math.round(Math.min(ASSISTANT_MAX_WIDTH, Math.max(ASSISTANT_MIN_WIDTH, numeric)));
}

export function isAssistantTab(value: unknown): value is AssistantTab {
  return typeof value === 'string' && ASSISTANT_TABS.some((tab) => tab.id === value);
}

export function isAssistantDockMode(value: unknown): value is AssistantDockMode {
  return typeof value === 'string' && ASSISTANT_DOCK_MODES.some((mode) => mode.id === value);
}

/**
 * What the dock restores from storage.
 *
 * Every field is re-validated: a stale `tab` falls back to the assistant instead of rendering
 * nothing, and a width from an older layout is clamped. This is the `06-conventions.md` §5 rule —
 * "a store persists only what is worth restoring, and re-validates what it reads".
 */
export function parseAssistantView(raw: unknown): AssistantViewState {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_ASSISTANT_VIEW };
  const record = raw as Record<string, unknown>;
  return {
    open: record.open === true,
    dockMode: isAssistantDockMode(record.dockMode) ? record.dockMode : DEFAULT_ASSISTANT_VIEW.dockMode,
    width: record.width === undefined ? ASSISTANT_DEFAULT_WIDTH : clampDockWidth(record.width),
    tab: isAssistantTab(record.tab) ? record.tab : DEFAULT_ASSISTANT_VIEW.tab,
    agentId: typeof record.agentId === 'string' && record.agentId.trim() ? record.agentId : null,
    // Only a stored `false` turns it off. A string like `"false"` is truthy to a checkbox and to a
    // capability check alike, which is the bug `docs/agents.md` records for agent capabilities.
    usePageContext: record.usePageContext !== false,
    showSkills: record.showSkills !== false,
  };
}

/** Whether a conversation came from the dock (a tag, so a rename never loses the fact). */
export function isAssistantSession(session: Pick<ChatSession, 'tags'> | null | undefined): boolean {
  return Array.isArray(session?.tags) && session.tags.includes(ASSISTANT_SESSION_TAG);
}

/**
 * The Recent list: real sessions, newest first.
 *
 * Sorted on `updatedAt` rather than trusting the order the server answered with, because a session
 * that was just resumed here may not have been re-fetched yet. An unparseable timestamp sorts last
 * instead of jumping to the top.
 */
export function recentConversations(meta: Record<string, ChatSession>, limit = ASSISTANT_RECENT_LIMIT): ChatSession[] {
  return Object.values(meta)
    .filter((session) => Boolean(session) && typeof session.id === 'string')
    .sort((a, b) => timestamp(b.updatedAt) - timestamp(a.updatedAt))
    .slice(0, limit);
}

function timestamp(value: string | undefined): number {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

/** The hero shows only for an empty thread; a conversation in progress is the content. */
export function heroVisible(messages: ReadonlyArray<unknown>): boolean {
  return messages.length === 0;
}

/**
 * The exported transcript.
 *
 * Markdown rather than the chat panel's `System:/User:` lines, because this is a document somebody
 * reads. The agent's name is kept where a message carries one — a room or a switched agent would
 * otherwise be flattened into "Assistant".
 */
export function assistantExportText(session: ChatSession | null, messages: ChatMessage[]): string {
  const title = session?.name?.trim() || 'Assistant conversation';
  const lines = [`# ${title}`, ''];
  for (const message of messages) {
    const speaker = message.role === 'user' ? 'You' : (message.agentName ?? 'Assistant');
    const content = message.content.trim();
    if (!content) continue;
    lines.push(`**${speaker}**`, '', content, '');
  }
  return lines.join('\n').trimEnd() + '\n';
}

/**
 * The dock's frame for a mode.
 *
 * Sits below the 56 px top bar so the shell's own controls stay reachable, and `float` keeps a gap
 * so the page is visibly behind it.
 */
export function dockFrameClass(mode: AssistantDockMode): string {
  const base = 'fixed z-[60] flex flex-col overflow-hidden bg-[var(--bg-1)] text-[var(--text-0)]';
  if (mode === 'float') {
    return `${base} bottom-4 right-4 top-[68px] rounded-[18px] border border-[var(--border-strong)] shadow-[var(--shadow-lg)]`;
  }
  if (mode === 'full') {
    return `${base} bottom-0 right-0 top-14 border-l border-[var(--border-c)] shadow-[-20px_0_60px_rgba(0,0,0,0.25)]`;
  }
  return `${base} bottom-0 right-0 top-14 border-l border-[var(--border-c)]`;
}

/**
 * The dock's width for a mode.
 *
 * `full` is the mockup's `min(940px, 100%)`; the other two use the persisted width. The mobile rule
 * lives in the root's class list (`!w-full`), because an inline width would otherwise win.
 */
export function dockWidthStyle(mode: AssistantDockMode, width: number): { width: string } {
  return { width: mode === 'full' ? 'min(940px, 100vw)' : `${clampDockWidth(width)}px` };
}
