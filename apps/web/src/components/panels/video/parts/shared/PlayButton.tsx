import { Pause, Play } from 'lucide-react';
import { useVideoPlayback } from '../../hooks/useVideoPlayback';

interface PlayButtonProps {
  url: string;
  id: string;
}

/** Play/pause toggle backed by the panel's shared video element. */
export function PlayButton({ url, id }: PlayButtonProps) {
  const { currentlyPlaying, togglePlayback } = useVideoPlayback();

  return (
    <button
      className="orch-icon-btn"
      onClick={(e) => { e.stopPropagation(); togglePlayback(url, id); }}
    >
      {currentlyPlaying === id ? <Pause size={12} /> : <Play size={12} />}
    </button>
  );
}
