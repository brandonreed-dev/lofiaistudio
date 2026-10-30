import { describe, expect, it } from 'vitest';
import type { ChatMessage, ChatSession } from '@lofiaistudio/shared';
import {
  ASSISTANT_DEFAULT_WIDTH,
  ASSISTANT_MAX_WIDTH,
  ASSISTANT_MIN_WIDTH,
  assistantExportText,
  clampDockWidth,
  DEFAULT_ASSISTANT_VIEW,
  dockFrameClass,
  dockWidthStyle,
  heroVisible,
  isAssistantDockMode,
  isAssistantSession,
  isAssistantTab,
  parseAssistantView,
  recentConversations,
} from './assistantHelpers';

/**
 * The dock's pure rules.
 *
 * Three of these exist because a persisted store goes wrong in a specific way: a width from an older
 * layout, a tab that no longer exists, and an agent id typed by hand. Each has to fall back rather
 * than render nothing.
 */

function session(overrides: Partial<ChatSession> = {}): ChatSession {
  return {
    id: 's1',
    name: 'Chat',
    modelId: 'gemma3',
    messageCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as ChatSession;
}

describe('clampDockWidth', () => {
  it('keeps a width inside the range', () => {
    expect(clampDockWidth(500)).toBe(500);
  });

  it('clamps below the minimum and above the maximum', () => {
    expect(clampDockWidth(10)).toBe(ASSISTANT_MIN_WIDTH);
    expect(clampDockWidth(5000)).toBe(ASSISTANT_MAX_WIDTH);
  });

  it('falls back for a value that is not a number', () => {
    // A NaN width would render `NaNpx` and collapse the dock.
    expect(clampDockWidth('wide')).toBe(ASSISTANT_DEFAULT_WIDTH);
    expect(clampDockWidth(undefined)).toBe(ASSISTANT_DEFAULT_WIDTH);
  });

  it('accepts a numeric string and rounds it', () => {
    expect(clampDockWidth('412.6')).toBe(413);
  });
});

describe('parseAssistantView', () => {
  it('returns the defaults for anything that is not an object', () => {
    expect(parseAssistantView(null)).toEqual(DEFAULT_ASSISTANT_VIEW);
    expect(parseAssistantView('nope')).toEqual(DEFAULT_ASSISTANT_VIEW);
  });

  it('drops a stored tab that no longer exists rather than rendering an empty dock', () => {
    expect(parseAssistantView({ tab: 'threads' }).tab).toBe('chat');
    // …and accepts the tabs that do exist, including the one added later.
    expect(parseAssistantView({ tab: 'channels' }).tab).toBe('channels');
  });

  it('keeps a valid tab, mode and agent', () => {
    expect(parseAssistantView({ tab: 'recent', dockMode: 'full', agentId: 'agent-jayne' })).toMatchObject({
      tab: 'recent',
      dockMode: 'full',
      agentId: 'agent-jayne',
    });
  });

  it('clamps a stored width and rejects a non-boolean open', () => {
    expect(parseAssistantView({ width: 9999 }).width).toBe(ASSISTANT_MAX_WIDTH);
    // `open: 'true'` must not read as open — the string is truthy but it is not a stored boolean.
    expect(parseAssistantView({ open: 'true' }).open).toBe(false);
    expect(parseAssistantView({ open: true }).open).toBe(true);
  });

  it('treats a blank agent id as no selection', () => {
    expect(parseAssistantView({ agentId: '   ' }).agentId).toBeNull();
  });
});

describe('isAssistantTab / isAssistantDockMode', () => {
  it('recognises the catalogue and refuses anything else', () => {
    expect(isAssistantTab('recent')).toBe(true);
    expect(isAssistantTab('nope')).toBe(false);
    expect(isAssistantDockMode('float')).toBe(true);
    expect(isAssistantDockMode(3)).toBe(false);
  });
});

describe('isAssistantSession', () => {
  it('reads the tag, not the name', () => {
    expect(isAssistantSession({ tags: ['assistant'] })).toBe(true);
    expect(isAssistantSession({ tags: ['work'] })).toBe(false);
    expect(isAssistantSession(null)).toBe(false);
    expect(isAssistantSession({ tags: undefined } as unknown as { tags: string[] })).toBe(false);
  });
});

describe('recentConversations', () => {
  it('orders newest first and puts an unreadable timestamp last', () => {
    const rows = recentConversations({
      a: session({ id: 'a', updatedAt: '2026-01-02T10:00:00.000Z' }),
      b: session({ id: 'b', updatedAt: '2026-01-03T10:00:00.000Z' }),
      c: session({ id: 'c', updatedAt: 'not a date' }),
    });

    expect(rows.map((row) => row.id)).toEqual(['b', 'a', 'c']);
  });

  it('caps the list', () => {
    const meta = Object.fromEntries(
      Array.from({ length: 5 }, (_, index) => [
        `s${index}`,
        session({ id: `s${index}`, updatedAt: `2026-01-0${index + 1}T00:00:00.000Z` }),
      ]),
    );

    expect(recentConversations(meta, 2)).toHaveLength(2);
  });
});

describe('heroVisible', () => {
  it('shows only while the thread is empty', () => {
    expect(heroVisible([])).toBe(true);
    expect(heroVisible([{}])).toBe(false);
  });
});

describe('assistantExportText', () => {
  const message = (overrides: Partial<ChatMessage>): ChatMessage =>
    ({ id: 'm1', role: 'user', content: 'hi', timestamp: new Date(), ...overrides }) as ChatMessage;

  it('names the session and keeps each speaker', () => {
    const text = assistantExportText(session({ name: 'Runtime health' }), [
      message({ id: 'm1', role: 'user', content: 'why is it offline?' }),
      message({ id: 'm2', role: 'assistant', content: 'ComfyUI is not running.', agentName: 'JAYNE' }),
    ]);

    expect(text).toContain('# Runtime health');
    expect(text).toContain('**You**\n\nwhy is it offline?');
    expect(text).toContain('**JAYNE**\n\nComfyUI is not running.');
  });

  it('falls back to a generic title and skips an empty reply', () => {
    const text = assistantExportText(null, [
      message({ id: 'm1', role: 'user', content: 'hello' }),
      // A streaming placeholder that produced nothing is not a message.
      message({ id: 'm2', role: 'assistant', content: '   ' }),
    ]);

    expect(text).toContain('# Assistant conversation');
    expect(text).not.toContain('**Assistant**');
  });
});

describe('dockFrameClass / dockWidthStyle', () => {
  it('gives float a rounded border and full a shadow, dock neither', () => {
    expect(dockFrameClass('float')).toContain('rounded-[18px]');
    expect(dockFrameClass('full')).toContain('shadow-[-20px_0_60px');
    expect(dockFrameClass('dock')).not.toContain('rounded-[18px]');
    expect(dockFrameClass('dock')).not.toContain('shadow-[-20px_0_60px');
  });

  it('gives full the mock width and the others the persisted, clamped one', () => {
    expect(dockWidthStyle('full', 400)).toEqual({ width: 'min(940px, 100vw)' });
    expect(dockWidthStyle('dock', 500)).toEqual({ width: '500px' });
    expect(dockWidthStyle('float', 10)).toEqual({ width: `${ASSISTANT_MIN_WIDTH}px` });
  });
});
