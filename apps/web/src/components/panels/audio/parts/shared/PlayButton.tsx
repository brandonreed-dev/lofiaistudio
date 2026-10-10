import { Play, Pause } from 'lucide-react';
import { useAudioPlayback } from '../../hooks/useAudioPlayback';

interface PlayButtonProps {
  audioUrl: string;
  id: string;
}

/** Play/pause toggle backed by the panel's shared audio element. */
export function PlayButton({ audioUrl, id }: PlayButtonProps) {
  const { currentlyPlaying, togglePlayback } = useAudioPlayback();

  return (
    <button
      className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors"
      onClick={(e) => {
        e.stopPropagation();
        togglePlayback(audioUrl, id);
      }}
    >
      {currentlyPlaying === id ? <Pause size={16} /> : <Play size={16} />}
    </button>
  );
}
