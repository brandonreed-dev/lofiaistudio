import { beforeEach, describe, expect, it, vi } from 'vitest';
import { uploadToStorage } from '@/lib/services/storageUpload';
import { api } from '@/lib/api';

vi.mock('@/lib/api', () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

describe('storageUpload.uploadToStorage', () => {
  beforeEach(() => {
    mockApi.mockReset();
  });

  it('posts a multipart body to the source, with the sub-path as a query', async () => {
    mockApi.mockResolvedValue({ path: '/home/.lofiaistudio/images/a-red-fox.png', name: 'a-red-fox.png' });
    const file = new Blob(['bytes'], { type: 'image/png' });

    const uploaded = await uploadToStorage({
      sourceId: 'lofiaistudio',
      file,
      filename: 'a-red-fox.png',
      subPath: 'images',
    });

    const [path, init] = mockApi.mock.calls[0];
    expect(path).toBe('/api/storage/upload/lofiaistudio?path=images');
    expect(init?.method).toBe('POST');
    const body = init?.body as FormData;
    expect(body).toBeInstanceOf(FormData);
    expect((body.get('file') as File).name).toBe('a-red-fox.png');
    expect(uploaded.name).toBe('a-red-fox.png');
  });

  it('omits the query when no sub-path is given', async () => {
    mockApi.mockResolvedValue({ path: '/x/img.png', name: 'img.png' });

    await uploadToStorage({ sourceId: 'lofiaistudio', file: new Blob(['x']), filename: 'img.png' });

    expect(mockApi.mock.calls[0][0]).toBe('/api/storage/upload/lofiaistudio');
  });
});
