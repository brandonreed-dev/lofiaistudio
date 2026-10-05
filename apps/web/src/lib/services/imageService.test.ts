import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateImage, type ImageGenerationResult } from '@/lib/services/imageService';
import { api } from '@/lib/api';

vi.mock('@/lib/api', () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

describe('imageService.generateImage', () => {
  beforeEach(() => {
    mockApi.mockReset();
  });

  const params = { width: 512, height: 512, steps: 20, cfgScale: 7.5 };

  it('routes to text-to-image and omits referenceImage when none is present', async () => {
    mockApi.mockResolvedValue({ images: ['img1'], seeds: [42] } as ImageGenerationResult);

    await generateImage({ modelId: 'model-a', prompt: 'a cat', params });

    const [path, init] = mockApi.mock.calls[0];
    expect(path).toBe('/api/image/text-to-image');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({
      modelId: 'model-a',
      prompt: 'a cat',
      negativePrompt: null,
      params,
    });
  });

  it('routes to image-to-image and sends the reference image when present', async () => {
    mockApi.mockResolvedValue({ images: ['img2'], seeds: [7] } as ImageGenerationResult);

    await generateImage({
      modelId: 'model-a',
      prompt: 'restyle',
      params,
      referenceImage: 'data:image/png;base64,AAA',
    });

    const [path, init] = mockApi.mock.calls[0];
    expect(path).toBe('/api/image/image-to-image');
    expect(JSON.parse(init?.body as string).referenceImage).toBe('data:image/png;base64,AAA');
  });

  it('attaches the runtime when a provider is supplied', async () => {
    mockApi.mockResolvedValue({ images: [], seeds: [] } as ImageGenerationResult);

    await generateImage({ modelId: 'm', prompt: 'p', params, provider: 'comfyui' });

    const [, init] = mockApi.mock.calls[0];
    expect(JSON.parse(init?.body as string).runtime).toBe('comfyui');
  });
});
