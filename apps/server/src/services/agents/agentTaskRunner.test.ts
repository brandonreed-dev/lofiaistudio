import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Agent } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * One agent task, run to completion.
 *
 * This is what makes the Agents panel's ▶ Run real, and what lets a schedule naming an `agentId`
 * actually run that agent. The suite uses the **real** recorder against an isolated store, so the
 * assertions are about the run row that lands in `agentRuns` — its runtime, its trigger, its
 * `toolsEnabled` — rather than about a mock being called.
 *
 * The two refusals matter most: an agent with no model, and an agent whose model is not connected.
 * Both must name the reason, because "the ▶ Run button did nothing" is the failure this replaces.
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-agent-task-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;
process.env.LOFIAISTUDIO_BUNDLE_DIR = '';

const { runAgentTask } = await import('./agentTaskRunner.js');
const { agentRunRepository } = await import('../repositories/index.js');

/** A chat-capable adapter that answers once and records what it was asked. */
function chatAdapter(reply = 'the answer') {
  const calls: Array<{ modelId: string; messages: Array<{ role: string; content: string }> }> = [];
  const adapter = {
    type: 'openai-compatible',
    isConnected: () => true,
    getSupportedModalities: () => ['text'],
    getModels: async () => [],
    // The chat contract returns the reply **string**; token counts arrive through the
    // `onUsage` listener, which is how a real adapter reports them.
    chat: async (
      modelId: string,
      messages: Array<{ role: string; content: string }>,
      _params?: unknown,
      _onToken?: unknown,
      onUsage?: (usage: { prompt: number; completion: number; total: number }) => void,
    ) => {
      calls.push({ modelId, messages });
      onUsage?.({ prompt: 3, completion: 7, total: 10 });
      return reply;
    },
  };
  return { adapter, calls };
}

/** A registry over one adapter, resolving the ids the fixtures use. */
function registryFor(
  adapter: ReturnType<typeof chatAdapter>['adapter'],
  runtime = 'openai-compatible',
): AdapterRegistry {
  return {
    get: (type: string) => (type === runtime ? adapter : undefined),
    getAll: () => [adapter],
    findModel: async (modelId: string) => ({ adapter, model: { id: modelId, modality: 'text', runtime } }),
  } as unknown as AdapterRegistry;
}

/**
 * An `ollama`-shaped adapter: this is the only runtime the tool loop runs on, so it is the only way to
 * reach the Craft branch.
 *
 * `chatCompleteRound` answers with the given messages in order, so a fixture states the conversation
 * the model has — one assistant turn asking for a tool, then the answer.
 */
function toolAdapter(scripted: Array<{ content?: string; toolCalls?: Array<{ name: string; arguments: string }> }>) {
  const seen: Array<{ messages: unknown; tools: unknown }> = [];
  let index = 0;
  const adapter = {
    type: 'ollama',
    isConnected: () => true,
    getSupportedModalities: () => ['text'],
    getModels: async () => [],
    // What the runner falls back to when the run has no tools at all.
    chat: async () => 'plain answer',
    chatCompleteRound: async (
      _modelId: string,
      messages: unknown,
      _params: unknown,
      tools: unknown,
    ): Promise<{ message: unknown }> => {
      seen.push({ messages, tools });
      const next = scripted[index] ?? { content: 'done' };
      index += 1;
      return { message: next };
    },
  };
  return { adapter, seen };
}

function agent(overrides: Partial<Agent> = {}): Agent {
  return {
    id: 'agent-1',
    name: 'JAYNE',
    role: 'assistant',
    model: 'local-model',
    status: 'active',
    systemPrompt: 'You are JAYNE.',
    skillIds: [],
    workflowIds: [],
    capabilities: {},
    ...overrides,
  } as Agent;
}

beforeAll(() => {
  expect(agentRunRepository.list()).toEqual([]);
});

beforeEach(() => {
  agentRunRepository.replace([]);
});

afterAll(async () => {
  await cleanupIsolatedStore(configDir);
});

describe('runAgentTask', () => {
  it('refuses an agent with no model, naming the agent', async () => {
    const { adapter } = chatAdapter();

    await expect(
      runAgentTask(
        { adapterRegistry: registryFor(adapter) },
        { agent: agent({ model: undefined }), prompt: 'hi', trigger: 'manual' },
      ),
    ).rejects.toThrow(/JAYNE has no model/);

    expect(agentRunRepository.list()).toEqual([]);
  });

  it('refuses when the model is not connected, rather than recording a run', async () => {
    const registry = {
      get: () => undefined,
      getAll: () => [],
      findModel: async () => undefined,
    } as unknown as AdapterRegistry;

    await expect(
      runAgentTask({ adapterRegistry: registry }, { agent: agent(), prompt: 'hi', trigger: 'manual' }),
    ).rejects.toThrow(/No connected text model/);
  });

  it('answers with the agent’s own system prompt, and records one run', async () => {
    const { adapter, calls } = chatAdapter('forty-two');

    const result = await runAgentTask(
      { adapterRegistry: registryFor(adapter), apiBaseUrl: 'http://api.test' },
      { agent: agent(), prompt: 'What is the answer?', trigger: 'manual' },
    );

    expect(result.reply).toBe('forty-two');
    expect(calls[0]?.messages[0]).toMatchObject({ role: 'system', content: 'You are JAYNE.' });
    expect(calls[0]?.messages[1]).toMatchObject({ role: 'user', content: 'What is the answer?' });
    expect(calls[0]?.modelId).toBe('local-model');

    const runs = agentRunRepository.list();
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      agentId: 'agent-1',
      label: 'What is the answer?',
      trigger: 'manual',
      status: 'completed',
      // The runtime recorded is the one that answered, not a hard-coded 'ollama'.
      runtime: 'openai-compatible',
      // This adapter cannot answer a tool round, so the panel must say the tools did not run.
      toolsEnabled: false,
    });
  });

  it('carries a schedule’s provenance onto the run', async () => {
    const { adapter } = chatAdapter();

    await runAgentTask(
      { adapterRegistry: registryFor(adapter) },
      { agent: agent(), prompt: 'nightly', trigger: 'schedule', scheduleId: 'job-1' },
    );

    expect(agentRunRepository.list()[0]).toMatchObject({ scheduleId: 'job-1', trigger: 'schedule' });
  });

  it('carries a workflow node’s origin, so the two records point at each other', async () => {
    const { adapter } = chatAdapter();

    await runAgentTask(
      { adapterRegistry: registryFor(adapter) },
      {
        agent: agent(),
        prompt: 'step',
        trigger: 'workflow',
        workflowId: 'wf-1',
        workflowRunId: 'run-9',
        nodeId: 'n2',
      },
    );

    expect(agentRunRepository.list()[0]).toMatchObject({
      trigger: 'workflow',
      workflowId: 'wf-1',
      workflowRunId: 'run-9',
      nodeId: 'n2',
    });
  });

  it('records a failed run when the adapter throws, and re-throws to the caller', async () => {
    const adapter = {
      ...chatAdapter().adapter,
      chat: async () => {
        throw new Error('runtime exploded');
      },
    };

    await expect(
      runAgentTask({ adapterRegistry: registryFor(adapter) }, { agent: agent(), prompt: 'boom', trigger: 'manual' }),
    ).rejects.toThrow('runtime exploded');

    // The attempt is still a run: the panel must show a failure rather than nothing.
    expect(agentRunRepository.list()[0]).toMatchObject({ status: 'failed', error: 'runtime exploded' });
  });
});

/**
 * The Craft branch.
 *
 * A scheduled task has **no approver**, so the tools it is handed are already narrowed to reading. The
 * three assertions that matter: a read runs, a write is never even offered, and Craft alone is enough
 * to give the run a tool loop — otherwise attaching a Craft app to a schedule with no skills would look
 * like it did nothing.
 */
describe('runAgentTask — Craft tools', () => {
  /** One app with a reading tool and a writing tool, as the registry reports it. */
  const photoApp = {
    id: 'photocraft' as const,
    name: 'PhotoCraft',
    allowedTools: 'read-only' as const,
    tools: [
      { name: 'doc_inspect', annotations: { readOnlyHint: true } },
      { name: 'command_run', annotations: { readOnlyHint: false } },
    ],
  };

  it('offers the reading tools and runs the one the model asks for', async () => {
    const { adapter } = toolAdapter([
      { content: '', toolCalls: [{ name: 'c_photocraft_doc_inspect', arguments: '{"index":0}' }] },
      { content: 'forty-two' },
    ]);
    const craftCall = async () => ({ text: '1200x800', isError: false, truncated: false });
    const seen: unknown[] = [];
    const craft = {
      apps: [photoApp],
      call: async (appId: 'photocraft', tool: string, args: Record<string, unknown>) => {
        seen.push({ appId, tool, args });
        return craftCall();
      },
    };

    const result = await runAgentTask(
      { adapterRegistry: registryFor(adapter, 'ollama'), craft },
      { agent: agent(), prompt: 'how big is it?', trigger: 'schedule' },
    );

    expect(result.reply).toBe('forty-two');
    expect(seen).toEqual([{ appId: 'photocraft', tool: 'doc_inspect', args: { index: 0 } }]);
    // Craft alone put this run in the tool loop.
    expect(result.toolsEnabled).toBe(true);
    expect(agentRunRepository.list()[0]).toMatchObject({ toolsEnabled: true });
  });

  it('never offers a writing tool, so the model is not asked a question nobody can answer', async () => {
    const { adapter, seen } = toolAdapter([
      { content: '', toolCalls: [{ name: 'c_photocraft_command_run', arguments: '{"id":"layer.delete"}' }] },
      { content: 'I cannot do that here.' },
    ]);
    let called = false;

    const result = await runAgentTask(
      {
        adapterRegistry: registryFor(adapter, 'ollama'),
        craft: {
          apps: [{ ...photoApp, allowedTools: 'read-only' }],
          call: async () => {
            called = true;
            return { text: '', isError: false, truncated: false };
          },
        },
      },
      { agent: agent(), prompt: 'delete the layer', trigger: 'schedule' },
    );

    expect(called).toBe(false);
    expect(result.reply).toBe('I cannot do that here.');
    // The tool was not in the list at all — this is the difference from "offered and skipped".
    const tools = seen[0]?.tools as Array<{ function: { name: string } }>;
    expect(tools.map((tool) => tool.function.name)).toEqual(['c_photocraft_doc_inspect']);
  });

  it('leaves the tool surface alone when there is no Craft access', async () => {
    const { adapter } = toolAdapter([{ content: 'plain answer' }]);

    const result = await runAgentTask(
      { adapterRegistry: registryFor(adapter, 'ollama'), craft: undefined },
      { agent: agent(), prompt: 'hi', trigger: 'manual' },
    );

    expect(result.toolsEnabled).toBe(false);
    expect(result.reply).toBe('plain answer');
  });
});
