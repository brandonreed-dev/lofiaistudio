import type { GeneratedVideo } from '@/stores/videoStore';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaUrl } from '@/lib/studioUrl';
import { videoFilename } from '../videoPromptHelpers';

/** Triggers a browser download for a video URL (resolved to the Studio in the shell). */
export function downloadVideo(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = studioMediaUrl(getStudioOrigin(), url);
  a.download = filename;
  a.click();
}

/**
 * Downloads a set of videos sequentially, reporting how many were requested —
 * a batch of twenty otherwise looks like nothing happened.
 */
export async function batchDownloadVideos(
  videos: Pick<GeneratedVideo, 'id' | 'prompt' | 'url'>[],
  pushToast?: (message: string) => void,
): Promise<void> {
  if (videos.length === 0) return;
  for (const video of videos) {
    if (video.url) downloadVideo(video.url, videoFilename(video));
  }
  pushToast?.(`Downloading ${videos.length} video${videos.length !== 1 ? 's' : ''}`);
}
