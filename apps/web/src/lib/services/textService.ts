import type { ProviderId, TextGenerationParams } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * One-shot text completion (`POST /api/text/complete`).
 *
 * The Chat panel streams tokens over the WebSocket; a caller that wants a
 * *single* answer — the Image panel's "Enhance" prompt rewrite — uses this
 * request/response route instead, so nothing has to hold a stream open.
 */

export interface TextCompletionRequest {
  modelId: string;
  prompt: string;
  params?: TextGenerationParams;
  /** Runtime or cloud provider that owns `modelId`. */
  provider?: ProviderId | null;
}

/** Returns the model's answer as plain text. */
export async function completeText({ modelId, prompt, params, provider }: TextCompletionRequest): Promise<string> {
  const body: Record<string, unknown> = { modelId, prompt };
  if (params) body.params = params;
  if (provider) body.provider = provider;

  const result = await api<{ text: string }>('/api/text/complete', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return result.text;
}
