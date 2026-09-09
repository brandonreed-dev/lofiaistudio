/** Triggers a browser download for a video URL. */
export function downloadVideo(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
}

/** Downloads a set of videos sequentially. */
export async function batchDownloadVideos(videos: { url: string; id: string }[]): Promise<void> {
  for (const video of videos) {
    if (video.url) await downloadVideo(video.url, `video-${video.id.slice(0, 8)}.mp4`);
  }
}
