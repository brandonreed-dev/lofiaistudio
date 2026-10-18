import { beforeEach, describe, expect, it, vi } from 'vitest';
import { completeText } from '@/lib/services/textService';
import { api } from '@/lib/api';

vi.mock('@/lib/api', () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

describe('textService.completeText', () => {
  beforeEach(() => {
    mockApi.mockReset();
  });

  it('posts the completion request and returns the text', async () => {
    mockApi.mockResolvedValue({ text: 'a red fox in snow' });

    const text = await completeText({
      modelId: 'qwen3:4b',
      prompt: 'enhance this',
      params: { temperature: 0.7 },
      provider: 'ollama',
    });

    const [path, init] = mockApi.mock.calls[0];
    expect(path).toBe('/api/text/complete');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({
      modelId: 'qwen3:4b',
      prompt: 'enhance this',
      params: { temperature: 0.7 },
      provider: 'ollama',
    });
    expect(text).toBe('a red fox in snow');
  });

  it('omits params and provider when the caller has none', async () => {
    mockApi.mockResolvedValue({ text: 'ok' });

    await completeText({ modelId: 'm', prompt: 'p' });

    const [, init] = mockApi.mock.calls[0];
    expect(JSON.parse(init?.body as string)).toEqual({ modelId: 'm', prompt: 'p' });
  });
});
