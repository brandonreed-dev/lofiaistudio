import { beforeEach, describe, expect, it, vi } from 'vitest';

const { add } = vi.hoisted(() => ({ add: vi.fn() }));

vi.mock('../repositories/index.js', () => ({ usageEventRepository: { add } }));

const { measureUsage, recordUsage, tokensFromStudioUsage } = await import('./usageRecorder.js');

beforeEach(() => {
  add.mockClear();
});

describe('recordUsage', () => {
  it('fills the identity fields and stores only the measurements it was given', () => {
    const event = recordUsage({
      modality: 'image',
      operation: 'text-to-image',
      source: 'api',
      runtime: 'comfyui',
      modelId: 'flux',
      status: 'completed',
      durationMs: 1200,
      units: 2,
    });

    expect(event.id).toBeTruthy();
    expect(event.createdAt).toBeTruthy();
    expect(add).toHaveBeenCalledWith(event);
    expect(event).toMatchObject({
      modality: 'image',
      runtime: 'comfyui',
      modelId: 'flux',
      status: 'completed',
      durationMs: 1200,
      units: 2,
    });
    // A runtime that reported nothing must not look like it reported zero.
    expect(event).not.toHaveProperty('tokens');
    expect(event).not.toHaveProperty('error');
  });

  it('keeps reported tokens and drops a zero cost estimate', () => {
    const event = recordUsage({
      modality: 'text',
      operation: 'chat',
      source: 'chat',
      status: 'completed',
      tokens: { completion: 12, total: 12 },
      estimatedCost: 0,
    });

    expect(event.tokens).toEqual({ completion: 12, total: 12 });
    expect(event).not.toHaveProperty('estimatedCost');
  });
});

describe('measureUsage', () => {
  it('records duration plus result-derived units and tokens', async () => {
    const result = await measureUsage(
      {
        modality: 'image',
        operation: 'text-to-image',
        source: 'api',
        units: (value: { images: string[]; tokens?: number }) => value.images.length,
        tokens: (value: { tokens?: number }) => (value.tokens ? { completion: value.tokens } : undefined),
      },
      async () => ({ images: ['a', 'b'], tokens: 7 }),
    );

    expect(result.images).toHaveLength(2);
    expect(add).toHaveBeenLastCalledWith(
      expect.objectContaining({
        status: 'completed',
        units: 2,
        tokens: { completion: 7 },
      }),
    );
  });

  it('records the attempt and re-throws when the call fails', async () => {
    await expect(
      measureUsage({ modality: 'video', operation: 'text-to-video', source: 'workflow' }, async () => {
        throw new Error('ComfyUI offline');
      }),
    ).rejects.toThrow('ComfyUI offline');

    expect(add).toHaveBeenLastCalledWith(
      expect.objectContaining({
        status: 'failed',
        error: 'ComfyUI offline',
        modality: 'video',
        source: 'workflow',
      }),
    );
  });

  it('reports the duration of a failed attempt too', async () => {
    await expect(
      measureUsage({ modality: 'text', operation: 'chat', source: 'api' }, async () => {
        throw new Error('nope');
      }),
    ).rejects.toThrow();

    const event = add.mock.calls.at(-1)?.[0];
    expect(typeof event.durationMs).toBe('number');
    expect(event.durationMs).toBeGreaterThanOrEqual(0);
  });
});
it('hands the recorded row and the result to onRecord exactly once', async () => {
  const seen: Array<{ status: string; hasResult: boolean }> = [];

  const result = await measureUsage(
    {
      modality: 'image',
      operation: 'text-to-image',
      source: 'api',
      onRecord: (event, value) => seen.push({ status: event.status, hasResult: value !== undefined }),
    },
    async () => ({ images: ['a'] }),
  );

  expect(result.images).toHaveLength(1);
  expect(seen).toEqual([{ status: 'completed', hasResult: true }]);
});

it('hands a failed row to onRecord without a result, then re-throws', async () => {
  const seen: Array<{ status: string; error?: string; hasResult: boolean }> = [];

  await expect(
    measureUsage(
      {
        modality: 'text',
        operation: 'chat',
        source: 'api',
        onRecord: (event, value) =>
          seen.push({
            status: event.status,
            ...(event.error ? { error: event.error } : {}),
            hasResult: value !== undefined,
          }),
      },
      async () => {
        throw new Error('runtime down');
      },
    ),
  ).rejects.toThrow('runtime down');

  expect(seen).toEqual([{ status: 'failed', error: 'runtime down', hasResult: false }]);
});

describe('tokensFromStudioUsage', () => {
  it('is undefined when nothing was reported', () => {
    expect(tokensFromStudioUsage(undefined)).toBeUndefined();
    expect(tokensFromStudioUsage({})).toBeUndefined();
  });

  it('keeps whichever counts exist and derives the total', () => {
    expect(tokensFromStudioUsage({ prompt_tokens: 10, completion_tokens: 5 })).toEqual({
      prompt: 10,
      completion: 5,
      total: 15,
    });
    // llama.cpp reports completion only.
    expect(tokensFromStudioUsage({ completion_tokens: 9 })).toEqual({ completion: 9, total: 9 });
    expect(tokensFromStudioUsage({ total_tokens: 42 })).toEqual({ total: 42 });
  });
});
