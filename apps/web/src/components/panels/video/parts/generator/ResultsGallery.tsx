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
    <div className="orch-card" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
      <div className="orch-card-header"><div className="orch-card-title"><Film size={14} />Results</div></div>
      <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
        {videos.length === 0 ? (
          <div style={{ textAlign: 'center', color: 'var(--text-2)', padding: 40 }}>
            <Film size={40} style={{ opacity: 0.3, marginBottom: 12 }} />
            <p style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>No videos generated yet</p>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 10 }}>
            {videos.map((video) => (
              <div
                key={video.id}
                style={{ position: 'relative', borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border-c)', cursor: 'pointer' }}
                onClick={() => setSelectedVideo(video)}
              >
                <video src={video.url} style={{ width: '100%', aspectRatio: '16/9', objectFit: 'cover' }} />
                <div style={{ position: 'absolute', top: 6, right: 6, display: 'flex', gap: 4 }}>
                  <StarButton id={video.id} className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors" />
                  <button
                    className="relative flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-black/50 text-white transition-colors"
                    title="Load prompt/params into generator"
                    onClick={(e) => { e.stopPropagation(); onLoadVideoConfig(video); }}
                  >
                    <RotateCcw size={12} />
                  </button>
                  <button
                    className="relative flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-black/50 text-white transition-colors"
                    title="Download video"
                    onClick={(e) => { e.stopPropagation(); downloadVideo(video.url, `video-${video.id.slice(0, 8)}.mp4`); }}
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
