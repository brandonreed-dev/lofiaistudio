import { describe, expect, it } from 'vitest';
import type { ChatMessage, TextGenerationParams } from '@lofiaistudio/shared';
import type { ToolRoundMessage } from './base.js';
import { openAiChatBody, openAiToolBody, openAiToolMessages, usageFromOpenAi } from './openaiChat.js';

/**
 * The OpenAI wire shape, in one module.
 *
 * Six cloud providers and the local OpenAI-compatible runtime are **one protocol**, and this is the
 * only place it is spelled. Three details are load-bearing and each one has bitten a provider:
 *
 * - `stream_options.include_usage` is what makes a streamed reply report token counts at all — without
 *   it the Dashboard shows `—` for every cloud chat;
 * - `stop: undefined` is sent deliberately (some servers treat a missing key differently from an empty
 *   one, and the field is part of the shape);
 * - a tool result identifies its call with `tool_call_id`, **not** a `name` — that difference from
 *   Ollama is exactly what a shared module prevents drifting.
 */
const PARAMS: TextGenerationParams = { temperature: 0.2, topP: 0.8, maxTokens: 100, stop: ['\n\n'] };

const MESSAGES: ChatMessage[] = [
  { id: 'm1', role: 'system', content: 'You are terse.', timestamp: new Date() },
  { id: 'm2', role: 'user', content: 'Hi', timestamp: new Date() },
] as ChatMessage[];

describe('usageFromOpenAi', () => {
  it('maps the reported counts', () => {
    expect(usageFromOpenAi({ usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 } })).toEqual({
      prompt: 10,
      completion: 4,
      total: 14,
    });
  });

  it('derives a total when the server omits it', () => {
    expect(usageFromOpenAi({ usage: { prompt_tokens: 10, completion_tokens: 4 } })).toEqual({
      prompt: 10,
      completion: 4,
      total: 14,
    });
  });

  it('answers undefined when nothing was reported, rather than a zero', () => {
    // "Not reported" must stay distinguishable from "reported 0" for the coverage caption.
    expect(usageFromOpenAi({})).toBeUndefined();
    expect(usageFromOpenAi({ usage: {} })).toBeUndefined();
  });
});

describe('openAiChatBody', () => {
  it('sends the model, the turns and the caller’s sampling', () => {
    const body = openAiChatBody('gpt-test', MESSAGES, PARAMS, false);

    expect(body).toMatchObject({
      model: 'gpt-test',
      messages: [
        { role: 'system', content: 'You are terse.' },
        { role: 'user', content: 'Hi' },
      ],
      temperature: 0.2,
      top_p: 0.8,
      max_tokens: 100,
      stop: ['\n\n'],
      stream: false,
    });
    // A non-streaming request must not ask for usage frames.
    expect(body).not.toHaveProperty('stream_options');
  });

  it('fills the documented defaults when the caller named none', () => {
    const body = openAiChatBody('m', MESSAGES, {}, false);

    expect(body).toMatchObject({ temperature: 0.7, top_p: 0.9, max_tokens: 2048 });
    // An absent seed stays out entirely rather than being sent as null.
    expect(body).not.toHaveProperty('seed');
  });

  it('asks for the usage frame only when streaming', () => {
    expect(openAiChatBody('m', MESSAGES, { seed: 7 }, true)).toMatchObject({
      stream: true,
      stream_options: { include_usage: true },
      seed: 7,
    });
  });
});

describe('openAiToolMessages', () => {
  it('gives a function call its type, and keeps the id when it has one', () => {
    const messages: ToolRoundMessage[] = [
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'call-1', name: 'search', arguments: { q: 'x' } }],
      },
    ];

    expect(openAiToolMessages(messages)).toEqual([
      {
        role: 'assistant',
        content: '',
        tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'search', arguments: { q: 'x' } } }],
      },
    ]);
  });

  it('identifies a tool result by its call id, not by a name', () => {
    // The one shape that differs from Ollama: a result carries `tool_call_id`.
    const messages: ToolRoundMessage[] = [{ role: 'tool', content: 'the result', toolCallId: 'call-1' }];

    expect(openAiToolMessages(messages)).toEqual([{ role: 'tool', content: 'the result', tool_call_id: 'call-1' }]);
  });

  it('omits content on a turn that has none', () => {
    const messages: ToolRoundMessage[] = [{ role: 'assistant', toolCalls: [{ name: 'f', arguments: {} }] }];

    const [wire] = openAiToolMessages(messages);

    expect(wire).not.toHaveProperty('content');
    // …and an id-less call omits the id rather than sending `undefined`.
    expect((wire?.tool_calls as Array<Record<string, unknown>>)[0]).not.toHaveProperty('id');
  });
});

describe('openAiToolBody', () => {
  it('sends exactly one round, and never streams it', () => {
    const body = openAiToolBody('m', [{ role: 'user', content: 'hi' }], PARAMS);

    expect(body).toMatchObject({ model: 'm', stream: false, temperature: 0.2, top_p: 0.8, max_tokens: 100 });
  });

  it('omits `tools` when the list is empty, because some servers 400 on it', () => {
    expect(openAiToolBody('m', [], PARAMS, [])).not.toHaveProperty('tools');
    expect(openAiToolBody('m', [], PARAMS, [{ type: 'function' }])).toMatchObject({
      tools: [{ type: 'function' }],
    });
  });
});
