/**
 * Debug helper: drives the Studio's `/ws` chat protocol exactly like the web
 * client does (same payload shape) and prints every frame with timings — the
 * fastest way to tell whether churn is server-side or client-side.
 *
 * Usage:
 *   npm run dev                                      # in another terminal
 *   node scripts/probe-ws-chat.mjs <modelId> [provider] [budgetMs]
 *
 * Example:
 *   node scripts/probe-ws-chat.mjs Qwen2.5-0.5B-Instruct-IQ2_M.gguf llama-cpp 60000
 */
import WebSocket from 'ws';

const port = process.env.PORT ?? '3001';
const modelId = process.argv[2] ?? 'Qwen2.5-0.5B-Instruct-IQ2_M.gguf';
const provider = process.argv[3] || undefined;
const budgetMs = Number(process.argv[4] ?? 60000);

const t0 = Date.now();
const el = () => `${Date.now() - t0}ms`;
let tokens = 0;
let tokenChars = 0;
let frames = 0;

const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);

ws.on('open', () => {
  console.log(el(), 'OPEN — sending chat', { modelId, provider });
  ws.send(
    JSON.stringify({
      type: 'chat',
      payload: {
        modelId,
        provider,
        messages: [{ role: 'user', content: 'Hello World' }],
        params: { temperature: 0.7, topP: 0.9, topK: 40, repeatPenalty: 1.1, maxTokens: 2048 },
        requestId: 'probe-1',
      },
    })
  );
});

ws.on('message', (data) => {
  frames++;
  const text = data.toString();
  let parsed: { type?: string; token?: string } = {};
  try {
    parsed = JSON.parse(text);
  } catch {
    // Non-JSON frame.
  }
  if (parsed.type === 'token') {
    tokens++;
    tokenChars += String(parsed.token ?? '').length;
    if (tokens === 1) console.log(el(), 'FIRST TOKEN', JSON.stringify(parsed.token));
    else if (tokens % 25 === 0) console.log(el(), `tokens=${tokens} chars=${tokenChars}`);
    return;
  }
  console.log(el(), 'FRAME', text.length > 300 ? `${text.slice(0, 300)}…` : text);
});

ws.on('error', (error) => console.log(el(), 'ERROR', (error as Error).message));
ws.on('close', () => console.log(el(), `CLOSE (frames=${frames} tokens=${tokens})`));

setTimeout(() => {
  console.log(el(), `TIMEOUT after ${budgetMs}ms — frames=${frames} tokens=${tokens} chars=${tokenChars}`);
  process.exit(0);
}, budgetMs);
