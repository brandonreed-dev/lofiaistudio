import { Film } from 'lucide-react';
import { useVideoStore } from '@/stores/videoStore';

/** Current-session results gallery (grid). Reads videos from the store. */
export function ResultsGallery() {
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
                style={{ borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border-c)', cursor: 'pointer' }}
                onClick={() => setSelectedVideo(video)}
              >
                <video src={video.url} style={{ width: '100%', aspectRatio: '16/9', objectFit: 'cover' }} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
