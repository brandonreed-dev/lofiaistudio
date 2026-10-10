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
      className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors"
      onClick={(e) => {
        e.stopPropagation();
        togglePlayback(url, id);
      }}
    >
      {currentlyPlaying === id ? <Pause size={16} /> : <Play size={16} />}
    </button>
  );
}
