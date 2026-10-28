import type { CloudProvider } from '@lofiaistudio/shared';
import { OpenAICompatibleAdapter } from './openaiCompatible.js';

/**
 * Together.ai.
 *
 * An OpenAI-compatible chat + `/models` provider, so the base class covers all of it (see
 * `openaiCompatible.ts`). Its catalogue is exclusively chat/instruct models; there is no
 * image or audio endpoint on this surface, which is why the catalogue entry lists `text` only.
 */
export class TogetherAiAdapter extends OpenAICompatibleAdapter {
  readonly provider: CloudProvider = 'together-ai';
  readonly name = 'Together.ai';

  constructor(apiKey: string, baseUrl = 'https://api.together.xyz/v1') {
    super(apiKey, baseUrl);
  }
}
