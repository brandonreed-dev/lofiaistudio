import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaUrl } from '@/lib/studioUrl';
import { downloadUrl, saveBlob } from '@/lib/services/downloadFile';

/** Saves an audio URL through the one download seam (native share in the shell). */
export function downloadAudio(url: string, filename: string): void {
  void downloadUrl(studioMediaUrl(getStudioOrigin(), url), filename).catch((error) => {
    console.error('Failed to download audio:', error);
  });
}

/**
 * Saves generated text.
 *
 * The Blob goes straight to the seam: the browser turns it into an object URL, and the
 * native shell writes and shares it, so a transcript export works on a phone too.
 */
export function downloadText(content: string, filename: string, type = 'text/plain'): void {
  void saveBlob(filename, new Blob([content], { type: `${type};charset=utf-8` })).catch((error) => {
    console.error('Failed to download text:', error);
  });
}
