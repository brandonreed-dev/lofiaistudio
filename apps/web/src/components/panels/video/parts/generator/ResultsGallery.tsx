import { Download, Film, RotateCcw } from 'lucide-react';
import { useVideoStore, type GeneratedVideo } from '@/stores/videoStore';
import { downloadVideo } from '../../hooks/useVideoDownloads';
import { StarButton } from '../shared/StarButton';

interface ResultsGalleryProps {
  onLoadVideoConfig: (video: GeneratedVideo) => void;
}

/**
 * Current-session results gallery (grid). Reads videos from the store; each
 * tile can be starred, downloaded, or loaded back into the generator.
 */
export function ResultsGallery({ onLoadVideoConfig }: ResultsGalleryProps) {
  const videos = useVideoStore((s) => s.videos);
  const setSelectedVideo = useVideoStore((s) => s.setSelectedVideo);

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors flex flex-1 flex-col">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          <Film size={14} />
          Results
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-3">
        {videos.length === 0 ? (
          <div className="p-10 text-center text-[var(--text-2)]">
            <Film size={40} className="mb-3 opacity-30" />
            <p className="mb-1 text-sm font-semibold">No videos generated yet</p>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-2.5">
            {videos.map((video) => (
              <div
                key={video.id}
                className="relative cursor-pointer overflow-hidden rounded-lg border border-[var(--border-c)]"
                onClick={() => setSelectedVideo(video)}
              >
                <video src={video.url} className="aspect-video w-full object-cover" />
                <div className="absolute right-1.5 top-1.5 flex gap-1">
                  <StarButton
                    id={video.id}
                    className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors"
                  />
                  <button
                    className="relative flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-black/50 text-white transition-colors"
                    title="Load prompt/params into generator"
                    onClick={(e) => {
                      e.stopPropagation();
                      onLoadVideoConfig(video);
                    }}
                  >
                    <RotateCcw size={12} />
                  </button>
                  <button
                    className="relative flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-black/50 text-white transition-colors"
                    title="Download video"
                    onClick={(e) => {
                      e.stopPropagation();
                      downloadVideo(video.url, `video-${video.id.slice(0, 8)}.mp4`);
                    }}
                  >
                    <Download size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
