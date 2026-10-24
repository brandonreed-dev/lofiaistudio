import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Agent, Skill } from '@lofiaistudio/shared';
import { MGMT_SKILL_CREATE, MGMT_SKILL_READ } from './constants.js';

/**
 * Tests for the agent tool-call loop.
 *
 * This was the last file in `src/agentTools/**` at 0.8% — 112 uncovered lines. It is
 * the dispatcher: it decides whether a model's tool call is a management tool, a
 * skill, or a workflow, and what the model is told afterwards.
 *
 * The collaborators are mocked, because what is under test is the dispatch and the
 * message bookkeeping rather than the tools themselves — those have their own files.
 */
const mocks = vi.hoisted(() => ({
  skills: [] as Skill[],
  skillTools: { tools: [] as unknown[], toolNameToSkillId: new Map<string, string>() },
  workflowTools: { tools: [] as unknown[], toolNameToWorkflowId: new Map<string, string>() },
  invokeSkill: vi.fn(),
  invokeWorkflow: vi.fn(),
  handleUserMgmtIntent: vi.fn(),
  safeBuildManagementTools: vi.fn(),
  safeBuildProjectTools: vi.fn(),
  updateSkill: vi.fn(),
}));

vi.mock('../services/repositories/index.js', () => ({
  skillRepository: {
    list: () => mocks.skills,
    update: (id: string, patch: Record<string, unknown>) => mocks.updateSkill(id, patch),
  },
}));

vi.mock('./skillTools.js', () => ({
  buildOllamaToolsFromSkills: () => mocks.skillTools,
  invokeSkillForAgentChat: mocks.invokeSkill,
}));

vi.mock('./workflowTools.js', () => ({
  buildOllamaToolsFromWorkflows: () => mocks.workflowTools,
  invokeWorkflowForAgentChat: mocks.invokeWorkflow,
}));

vi.mock('./managementTools.js', () => ({
  handleUserMgmtIntent: mocks.handleUserMgmtIntent,
  safeBuildManagementTools: mocks.safeBuildManagementTools,
}));

vi.mock('./projectTools.js', () => ({
  safeBuildProjectTools: mocks.safeBuildProjectTools,
}));

import { runAgentToolChat } from './runner.js';

/** A skill with sensible defaults. */
function skill(overrides: Partial<Skill> = {}): Skill {
  return { id: 'skill-1', name: 'Fetch', usedBy: 0, runs7d: 0, ...overrides } as Skill;
}

/** An agent with sensible defaults. */
function agent(overrides: Partial<Agent> = {}): Agent {
  return { id: 'a1', name: 'Alpha', ...overrides } as Agent;
}

/** The subset of `OllamaAdapter` the runner uses. */
type ChatAdapter = { chatCompleteRound: ReturnType<typeof vi.fn> };

/** An adapter whose `chatCompleteRound` returns the given messages in order. */
function adapterReturning(...messages: unknown[]): ChatAdapter {
  const chatCompleteRound = vi.fn();
  for (const message of messages) {
    chatCompleteRound.mockResolvedValueOnce({ message });
  }
  return { chatCompleteRound };
}

/** A tool call as Ollama reports it. */
function toolCall(name: string, args: Record<string, unknown> = {}) {
  return { function: { name, arguments: JSON.stringify(args) } };
}

/** Runs the loop with the usual options filled in. */
function run(overrides: Record<string, unknown> = {}) {
  const onToken = vi.fn();
  const adapter = (overrides.adapter as ChatAdapter) ?? adapterReturning({ content: 'done' });
  const promise = runAgentToolChat({
    adapter: adapter as never,
    modelId: 'm1',
    baseMessages: [{ role: 'user', content: 'hello' }],
    params: {} as never,
    skills: [skill()],
    workflows: [],
    apiBaseUrl: 'http://api',
    onToken,
    ...overrides,
  });
  return { promise, onToken, adapter };
}

beforeEach(() => {
  mocks.skills = [];
  mocks.skillTools = { tools: [{ type: 'function' }], toolNameToSkillId: new Map([['s_skill_1', 'skill-1']]) };
  mocks.workflowTools = { tools: [], toolNameToWorkflowId: new Map() };
  mocks.invokeSkill.mockReset();
  mocks.invokeWorkflow.mockReset();
  mocks.handleUserMgmtIntent.mockReset();
  mocks.handleUserMgmtIntent.mockReturnValue(null);
  mocks.safeBuildManagementTools.mockReset();
  mocks.safeBuildManagementTools.mockReturnValue({ tools: [], handlers: new Map() });
  mocks.safeBuildProjectTools.mockReset();
  mocks.safeBuildProjectTools.mockReturnValue({ tools: [], handlers: new Map() });
  mocks.updateSkill.mockReset();
});

describe('runAgentToolChat', () => {
  it('says so when there are no tools at all', async () => {
    mocks.skillTools = { tools: [], toolNameToSkillId: new Map() };

    const { promise, onToken } = run();

    await expect(promise).resolves.toBe('No tools are available for this agent.');
    expect(onToken).not.toHaveBeenCalled();
  });

  it('returns the model text when it answers without calling a tool', async () => {
    const { promise, onToken } = run({ adapter: adapterReturning({ content: 'Just an answer' }) });

    await expect(promise).resolves.toBe('Just an answer');
    expect(onToken.mock.calls.map((call) => call[0]).join('')).toBe('Just an answer');
  });

  it('sums the token counts reported across tool rounds', async () => {
    // A tool reply is several model calls. Reporting only the last round would
    // undercount exactly the requests that cost the most.
    mocks.invokeSkill.mockResolvedValue('tool result');
    const chatCompleteRound = vi
      .fn()
      .mockResolvedValueOnce({
        message: { role: 'assistant', content: '', tool_calls: [toolCall('s_skill_1')] },
        usage: { prompt: 10, completion: 2, total: 12 },
      })
      .mockResolvedValueOnce({
        message: { role: 'assistant', content: 'done' },
        usage: { prompt: 20, completion: 8, total: 28 },
      });
    const onUsage = vi.fn();

    const { promise } = run({ adapter: { chatCompleteRound }, onUsage });

    await expect(promise).resolves.toBe('done');
    expect(onUsage).toHaveBeenCalledWith({ prompt: 30, completion: 10, total: 40 });
  });

  it('keeps an unreported count absent instead of inventing a zero', async () => {
    const chatCompleteRound = vi
      .fn()
      .mockResolvedValueOnce({
        message: { role: 'assistant', content: '', tool_calls: [toolCall('s_skill_1')] },
        usage: { completion: 3, total: 3 },
      })
      .mockResolvedValueOnce({ message: { role: 'assistant', content: 'done' }, usage: { completion: 4, total: 4 } });
    const onUsage = vi.fn();

    const { promise } = run({ adapter: { chatCompleteRound }, onUsage });

    await expect(promise).resolves.toBe('done');
    expect(onUsage).toHaveBeenCalledWith({ completion: 7, total: 7 });
  });

  it('does not report usage for a runtime that reports none', async () => {
    const onUsage = vi.fn();

    const { promise } = run({ adapter: adapterReturning({ content: 'no counts' }), onUsage });

    await expect(promise).resolves.toBe('no counts');
    expect(onUsage).not.toHaveBeenCalled();
  });

  it('treats a missing message as no response', async () => {
    const { promise } = run({ adapter: adapterReturning(null) });

    await expect(promise).resolves.toBe('The model did not return a response. Please try again.');
  });

  it('reports a model failure instead of throwing', async () => {
    // Tool-calling failures are common enough — an Ollama without tool support — that
    // they are surfaced as text rather than an exception.
    const chatCompleteRound = vi.fn().mockRejectedValue(new Error('model exploded'));
    const { promise, onToken } = run({ adapter: { chatCompleteRound } });

    await expect(promise).resolves.toContain('I encountered an error while processing tools: model exploded');
    expect(onToken).toHaveBeenCalled();
  });

  it('adds the tool hint when the conversation has no system message', async () => {
    const { adapter } = run({ adapter: adapterReturning({ content: 'ok' }) });

    const [, messages] = adapter.chatCompleteRound.mock.calls[0] as [string, Array<{ role: string }>];
    expect(messages[0]?.role).toBe('system');
  });

  it('keeps an existing system message and appends the hint to it', async () => {
    const { adapter } = run({
      adapter: adapterReturning({ content: 'ok' }),
      baseMessages: [
        { role: 'system', content: 'You are Alpha.' },
        { role: 'user', content: 'hello' },
      ],
    });

    const [, messages] = adapter.chatCompleteRound.mock.calls[0] as [string, Array<{ role: string }>];
    expect(messages).toHaveLength(2);
    expect(messages[0]?.role).toBe('system');
    expect(messages[1]?.role).toBe('user');
  });
});

/** The tool message the model was given on the second round. */
function toolResultFor(adapter: ChatAdapter): string {
  const [, messages] = adapter.chatCompleteRound.mock.calls[1] as [string, Array<{ role: string; content: string }>];
  const toolMessage = messages.find((message) => message.role === 'tool');
  if (!toolMessage) throw new Error('No tool message was pushed');
  return toolMessage.content;
}

describe('run cancellation and progress', () => {
  it('reports each completed round, 1-based', async () => {
    mocks.invokeSkill.mockResolvedValue('tool result');
    const adapter = adapterReturning(
      { role: 'assistant', content: '', tool_calls: [toolCall('s_skill_1')] },
      { role: 'assistant', content: 'finished' },
    );
    const onRound = vi.fn();

    await run({ adapter, onRound }).promise;

    expect(onRound.mock.calls.map((call) => call[0])).toEqual([1, 2]);
  });

  it('stops before the next round when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const { promise, adapter } = run({ signal: controller.signal });

    await expect(promise).rejects.toThrow('Cancelled.');
    // No model call at all: a stopped run must not start work.
    expect(adapter.chatCompleteRound).not.toHaveBeenCalled();
  });

  it('hands the signal to the adapter so the in-flight call aborts', async () => {
    const controller = new AbortController();
    const { promise, adapter } = run({ signal: controller.signal });

    await promise;

    expect(adapter.chatCompleteRound).toHaveBeenCalledWith(
      'm1',
      expect.anything(),
      expect.anything(),
      expect.anything(),
      controller.signal,
    );
  });

  it('surfaces an abort during a round instead of answering with an apology', async () => {
    // The graceful tool-failure path must not swallow a cancellation: the caller
    // records the run as cancelled, and a text reply would record it as success.
    const controller = new AbortController();
    const adapter = {
      chatCompleteRound: vi.fn(async () => {
        controller.abort();
        throw new Error('The operation was aborted');
      }),
    };

    await expect(run({ adapter, signal: controller.signal }).promise).rejects.toThrow('aborted');
  });
});

describe('tool dispatch', () => {
  it('runs a skill tool and tells the model what it returned', async () => {
    mocks.invokeSkill.mockResolvedValue({ answer: 42 });
    const { promise, adapter } = run({
      adapter: adapterReturning(
        { content: '', tool_calls: [toolCall('s_skill_1', { q: 'x' })] },
        { content: 'finished' },
      ),
    });

    await expect(promise).resolves.toBe('finished');

    expect(mocks.invokeSkill).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'skill-1' }),
      { q: 'x' },
      'http://api',
      // No agent and no session in this run, so the provenance object is empty rather
      // than carrying `undefined` keys.
      {},
    );
    expect(JSON.parse(toolResultFor(adapter))).toEqual({ answer: 42 });
  });

  it('hands the invoker the agent and session that called the skill', async () => {
    // The run is recorded by the invoker, which is the only thing that knows who asked.
    mocks.invokeSkill.mockResolvedValue('ok');
    const { promise } = run({
      agent: agent(),
      sessionId: 'sess-1',
      adapter: adapterReturning({ content: '', tool_calls: [toolCall('s_skill_1')] }, { content: 'done' }),
    });

    await promise;

    expect(mocks.invokeSkill).toHaveBeenCalledWith(expect.objectContaining({ id: 'skill-1' }), {}, 'http://api', {
      agentId: 'a1',
      sessionId: 'sess-1',
    });
    // The old `runs7d`/`usedBy` bump is gone: the run log is the counter now, and a second
    // partial counter is what made the panel's figures unreconcilable.
    expect(mocks.updateSkill).not.toHaveBeenCalled();
  });

  it('reports a skill tool whose skill is no longer installed', async () => {
    const { promise, adapter } = run({
      adapter: adapterReturning({ content: '', tool_calls: [toolCall('s_skill_1')] }, { content: 'done' }),
      skills: [],
    });

    await promise;

    expect(toolResultFor(adapter)).toContain('Unknown skill tool');
  });

  it('runs a workflow tool', async () => {
    mocks.workflowTools = { tools: [{ type: 'function' }], toolNameToWorkflowId: new Map([['w_wf_1', 'wf-1']]) };
    mocks.invokeWorkflow.mockResolvedValue({ ok: true });
    const wf = { id: 'wf-1', name: 'Digest', enabled: true } as never;
    const { promise } = run({
      workflows: [wf],
      adapter: adapterReturning({ content: '', tool_calls: [toolCall('w_wf_1')] }, { content: 'done' }),
    });

    await promise;

    expect(mocks.invokeWorkflow).toHaveBeenCalledWith(wf, {}, 'http://api');
  });

  it('reports a workflow tool whose workflow is gone', async () => {
    mocks.workflowTools = { tools: [{ type: 'function' }], toolNameToWorkflowId: new Map([['w_wf_1', 'wf-1']]) };
    const { promise, adapter } = run({
      workflows: [],
      adapter: adapterReturning({ content: '', tool_calls: [toolCall('w_wf_1')] }, { content: 'done' }),
    });

    await promise;

    expect(toolResultFor(adapter)).toContain('Unknown workflow tool');
  });

  it('reports an unknown tool name rather than failing', async () => {
    const { promise, adapter } = run({
      adapter: adapterReturning({ content: '', tool_calls: [toolCall('nope')] }, { content: 'done' }),
    });

    await promise;

    expect(toolResultFor(adapter)).toContain('Unknown tool: nope');
  });

  it('treats unparseable tool arguments as empty', async () => {
    mocks.invokeSkill.mockResolvedValue('ok');
    const { promise } = run({
      adapter: adapterReturning(
        { content: '', tool_calls: [{ function: { name: 's_skill_1', arguments: '{not json' } }] },
        { content: 'done' },
      ),
    });

    await promise;

    expect(mocks.invokeSkill).toHaveBeenCalledWith(expect.anything(), {}, 'http://api', {});
  });

  it('reports a tool that threw as an error result', async () => {
    mocks.invokeSkill.mockRejectedValue(new Error('skill blew up'));
    const { promise, adapter } = run({
      adapter: adapterReturning({ content: '', tool_calls: [toolCall('s_skill_1')] }, { content: 'done' }),
    });

    await promise;

    expect(toolResultFor(adapter)).toContain('skill blew up');
  });

  it('dispatches a management tool through its handler', async () => {
    const handler = vi.fn().mockResolvedValue({ success: true });
    mocks.safeBuildManagementTools.mockReturnValue({
      tools: [{ type: 'function' }],
      handlers: new Map([[MGMT_SKILL_CREATE, handler]]),
    });
    const { promise } = run({
      agent: agent(),
      adapter: adapterReturning(
        { content: '', tool_calls: [toolCall(MGMT_SKILL_CREATE, { name: 'X' })] },
        { content: 'done' },
      ),
    });

    await promise;

    expect(handler).toHaveBeenCalledWith({ name: 'X' });
  });

  it('skips a tool call with no function name', async () => {
    const { promise } = run({
      adapter: adapterReturning({ content: '', tool_calls: [{ function: {} }] }, { content: 'done' }),
    });

    await expect(promise).resolves.toBe('done');
    expect(mocks.invokeSkill).not.toHaveBeenCalled();
  });
});

describe('management-intent interception', () => {
  const createIntent = { toolName: MGMT_SKILL_CREATE, toolContent: JSON.stringify({ success: true }) };

  it('injects the intercepted call and still lets the model answer', async () => {
    mocks.handleUserMgmtIntent.mockReturnValue(createIntent);
    const { promise, adapter } = run({ agent: agent() });

    await expect(promise).resolves.toBe('done');

    // The model sees the call and its result as prior turns, so its reply is about
    // the real outcome rather than a guess.
    const [, messages] = adapter.chatCompleteRound.mock.calls[0] as [string, Array<{ role: string }>];
    expect(messages.map((message) => message.role)).toEqual(['system', 'user', 'assistant', 'tool']);
  });

  it('answers a skill read directly, without a model round', async () => {
    mocks.skills = [skill({ name: 'Fetch', category: 'Text', executionType: 'http', enabled: true })];
    mocks.handleUserMgmtIntent.mockReturnValue({
      toolName: MGMT_SKILL_READ,
      toolContent: JSON.stringify({ skills: [] }),
    });
    const { promise, adapter, onToken } = run({
      agent: agent(),
      baseMessages: [{ role: 'user', content: 'do you see skill "Fetch"' }],
    });

    await expect(promise).resolves.toContain('Yes, I can see "Fetch" (category: Text, type: http, enabled: true)');
    // Read-only intent is answered without spending a model round.
    expect(adapter.chatCompleteRound).not.toHaveBeenCalled();
    expect(onToken.mock.calls.length).toBeGreaterThan(1);
  });

  it('lists the available skills when the named one is missing', async () => {
    mocks.skills = [skill({ name: 'Fetch' })];
    mocks.handleUserMgmtIntent.mockReturnValue({
      toolName: MGMT_SKILL_READ,
      toolContent: JSON.stringify({ skills: [] }),
    });
    const { promise } = run({
      agent: agent(),
      baseMessages: [{ role: 'user', content: 'do you see skill "Ghost"' }],
    });

    await expect(promise).resolves.toContain(`No, I don't see a skill named "Ghost"`);
    await expect(promise).resolves.toContain('"Fetch"');
  });

  it('lists every installed skill when the message names none', async () => {
    mocks.skills = [skill({ name: 'Fetch', category: 'Text', executionType: 'http' })];
    mocks.handleUserMgmtIntent.mockReturnValue({
      toolName: MGMT_SKILL_READ,
      toolContent: JSON.stringify({ skills: [] }),
    });
    const { promise } = run({
      agent: agent(),
      baseMessages: [{ role: 'user', content: 'list skills' }],
    });

    await expect(promise).resolves.toBe('Here are the installed skills: "Fetch" (Text, http).');
  });

  it('does not intercept when there is no agent to check capabilities against', async () => {
    const { promise } = run({ adapter: adapterReturning({ content: 'plain' }) });

    await expect(promise).resolves.toBe('plain');
    expect(mocks.handleUserMgmtIntent).not.toHaveBeenCalled();
  });
});

describe('round limits and the final check', () => {
  /** A model that keeps calling the same tool, optionally with text each round. */
  function loopingAdapter(content = '') {
    return {
      chatCompleteRound: vi.fn().mockResolvedValue({ message: { content, tool_calls: [toolCall('s_skill_1')] } }),
    };
  }

  it('gives up after the round limit with a usable message', async () => {
    // The model only ever called tools, so it produced no text to fall back on.
    mocks.invokeSkill.mockResolvedValue('ok');
    const looping = loopingAdapter();
    const { promise } = run({ adapter: looping });

    const result = await promise;

    // Eight rounds is MAX_TOOL_ROUNDS; the ninth would have been the answer.
    expect(looping.chatCompleteRound).toHaveBeenCalledTimes(8);
    expect(result).toBe(
      'I exceeded the maximum number of tool call rounds. Please try breaking your request into smaller steps.',
    );
  });

  it('returns the last assistant text when the rounds ran out with some', async () => {
    mocks.invokeSkill.mockResolvedValue('ok');
    const { promise } = run({ adapter: loopingAdapter('still working') });

    await expect(promise).resolves.toBe('still working');
  });

  it('corrects a claim of a skill change that never happened', async () => {
    // Only reachable after the round limit: an answer with no tool calls returns
    // earlier, so this check guards the "looped and then claimed success" path.
    mocks.invokeSkill.mockResolvedValue('ok');
    const { promise } = run({ adapter: loopingAdapter('I have created the skill for you.'), skills: [] });

    await expect(promise).resolves.toContain('I was unable to complete that management operation');
  });

  it('leaves a claim of a skill change alone when the list really did change', async () => {
    // The snapshot is taken at the start of the run, so a skill appearing while the
    // loop is working is exactly the real sequence. The skill has to be in
    // `options.skills` for the call to reach `invokeSkill` at all.
    mocks.invokeSkill.mockImplementation(async () => {
      mocks.skills = [skill()];
      return 'ok';
    });
    const { promise } = run({
      adapter: loopingAdapter('I have created the skill.'),
      skills: [skill()],
    });

    await expect(promise).resolves.toBe('I have created the skill.');
  });

  it('does not correct unrelated text that happens to mention skills', async () => {
    mocks.invokeSkill.mockResolvedValue('ok');
    const { promise } = run({ adapter: loopingAdapter('You have three skills installed.') });

    await expect(promise).resolves.toBe('You have three skills installed.');
  });
});
