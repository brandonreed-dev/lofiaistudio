import type { GeneratedVideo } from '@/stores/videoStore';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaUrl } from '@/lib/studioUrl';
import { downloadUrl } from '@/lib/services/downloadFile';
import { videoFilename } from '../videoPromptHelpers';

/** Saves a video URL through the one download seam (native share in the shell). */
export function downloadVideo(url: string, filename: string): void {
  void downloadUrl(studioMediaUrl(getStudioOrigin(), url), filename).catch((error) => {
    console.error('Failed to download video:', error);
  });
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
