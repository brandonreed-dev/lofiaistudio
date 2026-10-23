import { useCallback, useState } from 'react';
import { defined } from '@lofiaistudio/shared';
import type { RuntimeEndpointKey } from '../types';

/**
 * The per-endpoint *Test* action.
 *
 * Extracted from the panel it used to live in, behaviour unchanged — including the two
 * deliberate details that are easy to "tidy" into a bug:
 *
 * 1. **A raw `fetch`, not `lib/api`.** The target is a runtime URL the user typed, which is
 *    frequently a different origin (Ollama on another box, a hosted endpoint). `api()` would
 *    attach this app's session and launch tokens to it — a credential leak to a third party.
 *    The only header sent is the runtime's own bearer key, and only for Unsloth.
 * 2. **Unsloth is probed at `/v1/models`.** Its root has no probe path and it requires the
 *    bearer key, so the OpenAI-compatible model list is the thing that actually answers.
 */
export function useEndpointProbe() {
  const [testing, setTesting] = useState<RuntimeEndpointKey | null>(null);
  const [results, setResults] = useState<Partial<Record<RuntimeEndpointKey, boolean | null>>>({});

  const probe = useCallback(async (key: RuntimeEndpointKey, url: string, apiKey: string) => {
    setTesting(key);
    setResults((previous) => ({ ...previous, [key]: null }));
    try {
      const target = key === 'unsloth' ? `${url.replace(/\/+$/, '')}/v1/models` : url;
      const headers = key === 'unsloth' && apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined;
      const response = await fetch(target, {
        method: 'GET',
        ...defined('headers', headers),
        signal: AbortSignal.timeout(5000),
      });
      setResults((previous) => ({ ...previous, [key]: response.ok }));
    } catch {
      setResults((previous) => ({ ...previous, [key]: false }));
    }
    setTesting(null);
  }, []);

  return { testing, results, probe };
}
