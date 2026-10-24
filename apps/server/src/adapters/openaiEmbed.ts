/**
 * The OpenAI wire protocol's embeddings endpoint, shared the way `openaiChat` is.
 *
 * `POST /v1/embeddings` is spoken by OpenAI itself, Together, DeepSeek, OpenRouter, LM
 * Studio, `llama.cpp --server` and vLLM — one implementation, so the local runtime and the
 * cloud providers cannot drift. The response is positional (`data[i].embedding`), and
 * `index` is honoured when the server sends it because a batched reply is not required to
 * be in request order.
 */

export interface OpenAiEmbedOptions {
  /** Base URL, without a trailing slash. */
  endpoint: string;
  modelId: string;
  texts: string[];
  /** Extra headers (a cloud provider's authorization, an attribution header). */
  headers?: Record<string, string>;
  /** Injectable for tests. */
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

interface OpenAiEmbedResponse {
  data?: Array<{ embedding?: number[]; index?: number }>;
  error?: { message?: string };
}

/**
 * Embed `texts`, in order.
 *
 * Throws rather than padding: the caller indexes the result positionally against its
 * chunks, so a short answer would attach embeddings to the wrong text. A 200 with an empty
 * `data` array is therefore an error too.
 */
export async function embedViaOpenAi(options: OpenAiEmbedOptions): Promise<number[][]> {
  const { endpoint, modelId, texts, headers = {}, fetchImpl = fetch, signal } = options;
  if (texts.length === 0) return [];

  const init: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ model: modelId, input: texts }),
  };
  if (signal) init.signal = signal;

  const response = await fetchImpl(`${endpoint.replace(/\/+$/, '')}/v1/embeddings`, init);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
  }

  const payload = (await response.json()) as OpenAiEmbedResponse;
  if (payload.error?.message) throw new Error(payload.error.message);

  const data = payload.data ?? [];
  if (data.length !== texts.length) {
    throw new Error(
      `The embeddings endpoint returned ${data.length} vectors for ${texts.length} inputs, so they cannot be matched to their text.`,
    );
  }

  // `index` when present, else the array's own order. The comparator casts rather than
  // falling back to `0`: the check beside it guarantees every entry carries a number, so a
  // `?? 0` there would be an unreachable branch.
  const ordered = data.every((entry) => typeof entry.index === 'number')
    ? [...data].sort((left, right) => (left.index as number) - (right.index as number))
    : data;

  return ordered.map((entry) => {
    const embedding = entry.embedding;
    if (!Array.isArray(embedding) || embedding.length === 0) {
      throw new Error('The embeddings endpoint returned an empty vector.');
    }
    return embedding;
  });
}
