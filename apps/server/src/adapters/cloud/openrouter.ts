import type { CloudProvider } from '@lofiaistudio/shared';
import { OpenAICompatibleAdapter } from './openaiCompatible.js';

/**
 * OpenRouter.
 *
 * An inference aggregator with an OpenAI-compatible API — a *runtime* fallback, never
 * a download source. It adds attribution headers and reports display names and context
 * lengths in its catalog; the base class handles the rest.
 */
export class OpenRouterAdapter extends OpenAICompatibleAdapter {
  readonly provider: CloudProvider = 'openrouter';
  readonly name = 'OpenRouter';

  constructor(apiKey: string, baseUrl = 'https://openrouter.ai/api/v1') {
    super(apiKey, baseUrl);
  }

  /** OpenRouter asks callers to identify themselves. */
  protected override headers(json = true): Record<string, string> {
    return {
      ...super.headers(json),
      'HTTP-Referer': 'https://lofiaistudio.com',
      'X-Title': 'LoFi AI Studio',
    };
  }
}
