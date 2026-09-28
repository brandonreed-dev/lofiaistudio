/**
 * Debug helper: drives the real Studio UI in Chrome and traces every WebSocket
 * frame, console message and streamed token — useful when "the model never
 * streams" needs to be attributed to the client, the proxy or the runtime.
 *
 * Uses the *installed* Chrome via `playwright-core` (no browser download).
 *
 * Usage:
 *   npm run dev                        # in another terminal
 *   node scripts/debug-ui-chat.mjs [modelId] [budgetMs]
 *
 * Defaults to `Qwen2.5-0.5B-Instruct-IQ2_M.gguf` and a 120s budget.
 */
import { chromium } from 'playwright-core';

const APP = process.env.APP_URL ?? 'http://localhost:5173';
const MODEL = process.argv[2] ?? 'Qwen2.5-0.5B-Instruct-IQ2_M.gguf';
const BUDGET_MS = Number(process.argv[3] ?? 120000);

const t0 = Date.now();
const log = (...args) => console.log(`[${Date.now() - t0}ms]`, ...args);

let tokens = 0;
let chars = 0;
let firstTokenAt = 0;
let complete = null;
let errorFrame = null;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ viewport: { width: 1500, height: 950 } });
const page = await context.newPage();

page.on('console', (msg) => {
  const text = msg.text();
  if (/\[vite\]|Download the React DevTools/.test(text)) return;
  log(`BROWSER.${msg.type()}`, text.slice(0, 300));
});
page.on('pageerror', (err) => log('PAGEERROR', String(err).slice(0, 400)));
page.on('requestfailed', (req) => log('REQFAILED', req.url(), req.failure()?.errorText));

page.on('websocket', (ws) => {
  log('WS OPEN', ws.url());
  ws.on('framesent', (frame) => {
    const s = String(frame.payload);
    log('WS SEND ->', s.length > 400 ? `${s.slice(0, 400)}…` : s);
  });
  ws.on('framereceived', (frame) => {
    const s = String(frame.payload);
    let parsed = {};
    try {
      parsed = JSON.parse(s);
    } catch {
      // Non-JSON frame.
    }
    if (parsed.type === 'token') {
      tokens++;
      chars += String(parsed.token ?? '').length;
      if (tokens === 1) {
        firstTokenAt = Date.now() - t0;
        log('WS <- FIRST TOKEN', JSON.stringify(parsed.token));
      } else if (tokens % 20 === 0) {
        log(`WS <- tokens=${tokens} chars=${chars}`);
      }
      return;
    }
    if (parsed.type === 'complete') complete = parsed.content;
    if (parsed.type === 'error') errorFrame = parsed.error;
    log('WS <-', s.length > 400 ? `${s.slice(0, 400)}…` : s);
  });
  ws.on('close', () => log('WS CLOSE', ws.url()));
});

await page.goto(`${APP}/text`, { waitUntil: 'domcontentloaded' });
log('navigated to /text');

// The Parameters toggle reveals the provider + model selects.
await page.getByRole('button', { name: /Parameters/i }).click({ timeout: 20000 });
log('opened Parameters');

const selects = page.locator('select.orch-select');
await selects.nth(0).selectOption('llama-cpp', { timeout: 20000 });
log('provider = llama-cpp');
await page.waitForTimeout(500);
await selects.nth(1).selectOption(MODEL, { timeout: 20000 });
log('model =', MODEL);

const composer = page.getByPlaceholder(/Type a message/i);
await composer.fill('Hello World');
await composer.press('Enter');
log('sent "Hello World"');

const deadline = Date.now() + BUDGET_MS;
let lastSeen = '';
while (Date.now() < deadline) {
  const bubble = await page
    .locator('.orch-chat-messages')
    .innerText()
    .catch(() => '');
  if (bubble !== lastSeen) {
    lastSeen = bubble;
    log('DOM:', JSON.stringify(bubble.replace(/\s+/g, ' ').slice(-300)));
  }
  if (complete !== null || errorFrame !== null) break;
  await page.waitForTimeout(1000);
}

log('--- RESULT ---');
log('tokens:', tokens, 'chars:', chars, 'firstTokenAt:', firstTokenAt ? `${firstTokenAt}ms` : 'never');
log('complete:', complete === null ? null : JSON.stringify(String(complete).slice(0, 300)));
log('errorFrame:', errorFrame);

await browser.close();
process.exit(0);
