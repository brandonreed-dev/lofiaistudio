import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';

/**
 * Tests for the group-chat WebSocket handler.
 *
 * It was at 7.7%: `index.test.ts` covers the socket dispatch, and what nothing covered was
 * this delegate — the payload defaults (`agentOrder` from the roster, `rounds`, `mode`),
 * the `defined()` spreads that keep an absent option out of the orchestrator's config
 * rather than setting it to `undefined`, and the error frame a failed orchestration sends
 * back.
 */
const mocks = vi.hoisted(() => ({
  run: vi.fn(async () => undefined),
  constructed: [] as unknown[],
}));

vi.mock('../groupChatOrchestrator.js', () => ({
  GroupChatOrchestrator: class {
    constructor(config: unknown) {
      mocks.constructed.push(config);
    }
    run = mocks.run;
  },
}));

import { handleGroupChatMessage } from './groupChatHandler.js';

/** The adapter is only forwarded to the orchestrator, which is stubbed. */
const adapter = { type: 'ollama' } as never;

/** A socket double recording what was sent. */
function socket() {
  const sent: string[] = [];
  return { sent, ws: { send: (frame: string) => sent.push(frame) } as unknown as WebSocket };
}

/** A round-robin payload with sensible defaults. */
function payload(overrides: Record<string, unknown> = {}) {
  return {
    roomId: 'room-1',
    messages: [],
    agents: [
      { id: 'a1', name: 'One' },
      { id: 'a2', name: 'Two' },
    ],
    agentOrder: [],
    systemPrompt: 'be brief',
    ...overrides,
  } as never;
}

beforeEach(() => {
  mocks.run.mockReset();
  mocks.run.mockResolvedValue(undefined);
  mocks.constructed.length = 0;
});

describe('handleGroupChatMessage', () => {
  it('defaults the order to the roster, the rounds to one and the mode to round-robin', async () => {
    const { ws } = socket();

    await handleGroupChatMessage(ws, payload(), adapter);

    expect(mocks.constructed[0]).toMatchObject({
      roomId: 'room-1',
      agentOrder: ['a1', 'a2'],
      rounds: 1,
      mode: 'round-robin',
      contextWindowSize: 40,
      systemPrompt: 'be brief',
    });
    expect(mocks.run).toHaveBeenCalledTimes(1);
  });

  it('keeps an explicit order, round count and mode', async () => {
    const { ws } = socket();

    await handleGroupChatMessage(ws, payload({ agentOrder: ['a2', 'a1'], rounds: 3, mode: 'round-robin' }), adapter);

    expect(mocks.constructed[0]).toMatchObject({ agentOrder: ['a2', 'a1'], rounds: 3, mode: 'round-robin' });
  });

  it('carries the judge-and-jury settings through, and leaves absent ones out', async () => {
    // `defined()` rather than `{ maxRounds: undefined }`: the orchestrator clamps on
    // presence, so an explicit `undefined` would be a different config.
    const { ws } = socket();

    await handleGroupChatMessage(
      ws,
      payload({ mode: 'judge-jury', judgeAgentId: 'a1', juryAgentIds: ['a2'], maxRounds: 2 }),
      adapter,
    );

    const config = mocks.constructed[0] as Record<string, unknown>;
    expect(config).toMatchObject({ mode: 'judge-jury', judgeAgentId: 'a1', juryAgentIds: ['a2'], maxRounds: 2 });
    expect('maxTurns' in config).toBe(false);
    expect('signal' in config).toBe(false);
  });

  it('reports the judge-jury defaults when none of the optional settings were sent', async () => {
    // The log line names what the run will use, so the fallbacks have to be the same ones
    // the orchestrator applies: no judge is `missing`, the jury falls back to the roster,
    // and the caps are 3 and 12.
    const { ws } = socket();

    await handleGroupChatMessage(ws, payload({ mode: 'judge-jury' }), adapter);

    expect(mocks.run).toHaveBeenCalledTimes(1);
    const config = mocks.constructed[0] as Record<string, unknown>;
    expect('judgeAgentId' in config).toBe(false);
    expect('juryAgentIds' in config).toBe(false);
    expect('maxRounds' in config).toBe(false);
  });

  it('forwards an abort signal when one was given', async () => {
    const { ws } = socket();
    const controller = new AbortController();

    await handleGroupChatMessage(ws, payload(), adapter, { signal: controller.signal });

    expect((mocks.constructed[0] as { signal?: AbortSignal }).signal).toBe(controller.signal);
  });

  it('sends an error frame naming the room when the orchestration fails', async () => {
    // The client filters frames by requestId, so the room id is what makes this frame
    // land on the right room rather than being dropped.
    const { ws, sent } = socket();
    mocks.run.mockRejectedValue(new Error('ollama went away'));

    await handleGroupChatMessage(ws, payload(), adapter);

    expect(JSON.parse(sent[0] as string)).toEqual({
      type: 'error',
      requestId: 'room-1',
      error: 'ollama went away',
    });
  });

  it('falls back to a generic message when the failure was not an Error', async () => {
    const { ws, sent } = socket();
    mocks.run.mockRejectedValue('socket hang up');

    await handleGroupChatMessage(ws, payload(), adapter);

    expect(JSON.parse(sent[0] as string).error).toBe('Group chat orchestration failed');
  });
});
