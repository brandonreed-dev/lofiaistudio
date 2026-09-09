import { Star } from 'lucide-react';
import { useAudioStore } from '@/stores/audioStore';

interface StarButtonProps {
  id: string;
  className?: string;
}

/** Star toggle for an audio result. */
export function StarButton({ id, className = 'orch-icon-btn' }: StarButtonProps) {
  const toggleStar = useAudioStore((s) => s.toggleStar);
  const isStarred = useAudioStore((s) => s.isStarred);

  return (
    <button
      className={className}
      onClick={(e) => { e.stopPropagation(); toggleStar(id); }}
    >
      <Star size={12} fill={isStarred(id) ? 'currentColor' : 'none'} />
    </button>
  );
}
