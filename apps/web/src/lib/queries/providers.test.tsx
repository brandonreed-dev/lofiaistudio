import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { ProviderDescriptor } from '@lofiaistudio/shared';
import { providerKeys, useProviders } from './providers';
import { queryDefaults } from '@/lib/queryClient';
import { api } from '@/lib/api';

vi.mock('@/lib/api', () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

beforeEach(() => {
  mockApi.mockReset();
});

function makeWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { ...queryDefaults, retry: false } },
  });
  return {
    client,
    Wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  };
}

const textProviders: ProviderDescriptor[] = [
  { id: 'ollama', name: 'Ollama', kind: 'local', modalities: ['text'] },
] as ProviderDescriptor[];

const audioProviders: ProviderDescriptor[] = [
  { id: 'qwen3-tts', name: 'Qwen3 TTS', kind: 'local', modalities: ['audio'] },
] as ProviderDescriptor[];

describe('useProviders', () => {
  it('asks for one modality', async () => {
    mockApi.mockResolvedValue(textProviders);
    const { Wrapper } = makeWrapper();

    const { result } = renderHook(() => useProviders('text'), { wrapper: Wrapper });

    await waitFor(() => expect(result.current.data).toEqual(textProviders));
    expect(mockApi.mock.calls[0][0]).toBe('/api/providers?modality=text');
  });

  it('keeps each modality in its own cache entry', async () => {
    // The store held one array for all modalities, so these two clobbered each other.
    mockApi.mockImplementation(async (path: string) =>
      path.includes('audio') ? audioProviders : textProviders,
    );
    const { client, Wrapper } = makeWrapper();

    const text = renderHook(() => useProviders('text'), { wrapper: Wrapper });
    await waitFor(() => expect(text.result.current.data).toEqual(textProviders));

    const audio = renderHook(() => useProviders('audio'), { wrapper: Wrapper });
    await waitFor(() => expect(audio.result.current.data).toEqual(audioProviders));

    // Both survive: asking for audio did not overwrite what text had cached.
    expect(client.getQueryData(providerKeys.forModality('text'))).toEqual(textProviders);
    expect(client.getQueryData(providerKeys.forModality('audio'))).toEqual(audioProviders);
    expect(mockApi).toHaveBeenCalledTimes(2);
  });

  it('serves a repeat read of the same modality from the cache', async () => {
    mockApi.mockResolvedValue(textProviders);
    const { Wrapper } = makeWrapper();

    const first = renderHook(() => useProviders('text'), { wrapper: Wrapper });
    await waitFor(() => expect(first.result.current.data).toBeTruthy());

    const second = renderHook(() => useProviders('text'), { wrapper: Wrapper });
    await waitFor(() => expect(second.result.current.data).toBeTruthy());

    expect(mockApi).toHaveBeenCalledTimes(1);
  });
});
