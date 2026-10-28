import { randomUUID } from 'node:crypto';
import type { CloudProvider } from '@lofiaistudio/shared';
import { OpenAICompatibleAdapter } from './openaiCompatible.js';

/**
 * OpenCode — Console (pay-as-you-go) and Go (subscription).
 *
 * One OpenAI-compatible gateway with two billing plans and two base URLs:
 *
 * - **Console** — `https://opencode.ai/inference/openai/v1`, pay per request.
 * - **Go** — `https://opencode.ai/inference/go/v1`, a monthly subscription.
 *
 * The Go plan asks clients to do two things Console does not: identify themselves with a
 * real user agent rather than an SDK default, and send a stable session id in
 * `x-opencode-session` so requests can be routed and prompt-cached. Studio sends both for
 * either plan — it costs nothing on Console, and a Go key arriving without them is the case
 * the provider's docs warn about.
 *
 * **One limitation, stated rather than hidden:** the id is stable *per adapter instance*
 * (per process), not per conversation, because `CloudAdapter.chat` has no conversation id to
 * use. Routing still works; it simply cannot distinguish two chats from one client.
 */
export class OpenCodeAdapter extends OpenAICompatibleAdapter {
  readonly provider: CloudProvider;
  readonly name: string;
  /** Stable for the life of this adapter; see the class note. */
  private readonly sessionId = randomUUID();

  constructor(variant: 'console' | 'go', apiKey: string, baseUrl?: string) {
    const isGo = variant === 'go';
    super(
      apiKey,
      baseUrl ?? (isGo ? 'https://opencode.ai/inference/go/v1' : 'https://opencode.ai/inference/openai/v1'),
    );
    this.provider = isGo ? 'opencode-go' : 'opencode';
    this.name = isGo ? 'OpenCode Go' : 'OpenCode Console';
  }

  protected override headers(json = true): Record<string, string> {
    return {
      ...super.headers(json),
      'User-Agent': 'lofiaistudio/0.2.0',
      'x-opencode-session': this.sessionId,
    };
  }
}
