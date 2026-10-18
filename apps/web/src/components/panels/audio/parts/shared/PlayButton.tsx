import { Play, Pause } from 'lucide-react';
import { useAudioPlayback } from '../../hooks/useAudioPlayback';

interface PlayButtonProps {
  audioUrl: string;
  id: string;
  /** 'round' is the accent-filled circle the result cards use; 'icon' is the list-row button. */
  variant?: 'icon' | 'round';
}

const ICON =
  'relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors';
const ROUND =
  'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-[var(--accent)] text-white transition-colors hover:bg-[#8c6cff]';

/** Play/pause toggle backed by the panel's shared audio element. */
export function PlayButton({ audioUrl, id, variant = 'icon' }: PlayButtonProps) {
  const { currentlyPlaying, togglePlayback } = useAudioPlayback();
  const playing = currentlyPlaying === id;

  return (
    <button
      type="button"
      aria-label={playing ? 'Pause' : 'Play'}
      className={variant === 'round' ? ROUND : ICON}
      onClick={(e) => {
        e.stopPropagation();
        togglePlayback(audioUrl, id);
      }}
    >
      {playing ? <Pause size={variant === 'round' ? 14 : 16} /> : <Play size={variant === 'round' ? 14 : 16} />}
    </button>
  );
}
