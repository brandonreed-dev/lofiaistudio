import type { CloudProvider } from '@lofiaistudio/shared';
import { OpenAICompatibleAdapter } from './openaiCompatible.js';

/**
 * Cline.
 *
 * Cline is best known as a coding agent, but it also publishes a plain OpenAI-compatible Chat
 * Completions API (`https://api.cline.bot/api/v1`) billed through a Cline account, with model
 * ids in the `vendor/model` form (`anthropic/claude-sonnet-4-6`). That is all this needs to be:
 * the base class handles chat, streaming and `/models`.
 *
 * Two optional headers are sent because the provider documents them for attribution —
 * `X-Title` and `HTTP-Referer` — so Studio's requests are identifiable in the account's usage
 * log rather than looking like an anonymous client.
 */
export class ClineAdapter extends OpenAICompatibleAdapter {
  readonly provider: CloudProvider = 'cline';
  readonly name = 'Cline';

  constructor(apiKey: string, baseUrl = 'https://api.cline.bot/api/v1') {
    super(apiKey, baseUrl);
  }

  protected override headers(json = true): Record<string, string> {
    return {
      ...super.headers(json),
      'X-Title': 'LoFi AI Studio',
      'HTTP-Referer': 'https://lofiaistudio.com',
    };
  }

  /** Cline's catalogue is chat models only, so the base filter is enough. */
  protected override catalogFilter(id: string): boolean {
    return id.includes('/');
  }
}
