import { Star } from 'lucide-react';
import { useVideoStore } from '@/stores/videoStore';

interface StarButtonProps {
  id: string;
  className?: string;
}

/** Star toggle for a generated video. */
export function StarButton({ id, className = 'orch-icon-btn' }: StarButtonProps) {
  const toggleStar = useVideoStore((s) => s.toggleStar);
  const isStarred = useVideoStore((s) => s.isStarred);

  return (
    <button
      className={className}
      onClick={(e) => { e.stopPropagation(); toggleStar(id); }}
    >
      <Star size={12} fill={isStarred(id) ? 'currentColor' : 'none'} />
    </button>
  );
}
