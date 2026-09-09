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
      className="orch-icon-btn"
      onClick={(e) => { e.stopPropagation(); togglePlayback(audioUrl, id); }}
    >
      {currentlyPlaying === id ? <Pause size={12} /> : <Play size={12} />}
    </button>
  );
}
