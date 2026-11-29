/**
 * Downloads for the audio panel.
 *
 * Extracted from `useAudioPlayback` — which now only plays — so the WAV, the
 * transcript export and the history metadata export share one implementation
 * instead of three copies of the `document.createElement('a')` dance.
 */

import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaUrl } from '@/lib/studioUrl';

/** Triggers a browser download for a URL (a blob URL, a data URL, or a Studio file). */
export function downloadAudio(url: string, filename: string): void {
  const anchor = document.createElement('a');
  anchor.href = studioMediaUrl(getStudioOrigin(), url);
  anchor.download = filename;
  anchor.click();
}

/**
 * Triggers a browser download for generated text.
 *
 * The object URL is revoked straight after the click, which is what the history
 * toolbar has always done — the browser has already taken its reference by then.
 */
export function downloadText(content: string, filename: string, type = 'text/plain'): void {
  const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }));
  downloadAudio(url, filename);
  URL.revokeObjectURL(url);
}
