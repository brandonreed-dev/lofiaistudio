import type { CloudProvider } from '@lofiaistudio/shared';
import { OpenAICompatibleAdapter } from './openaiCompatible.js';

/**
 * Deepseek.
 *
 * An OpenAI-compatible provider: everything except the name and the base URL is the
 * base class (see `openaiCompatible.ts`). This file used to be 152 lines of it.
 */
export class DeepseekAdapter extends OpenAICompatibleAdapter {
  readonly provider: CloudProvider = 'deepseek';
  readonly name = 'Deepseek';

  constructor(apiKey: string, baseUrl = 'https://api.deepseek.com/v1') {
    super(apiKey, baseUrl);
  }
}
