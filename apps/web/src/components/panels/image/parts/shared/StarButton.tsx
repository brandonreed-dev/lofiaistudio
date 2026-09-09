import { Star } from 'lucide-react';
import { useImageStore } from '@/stores/imageStore';

interface StarButtonProps {
  id: string;
  className?: string;
}

/** Star toggle for a generated image. */
export function StarButton({ id, className = 'orch-icon-btn' }: StarButtonProps) {
  const toggleStar = useImageStore((s) => s.toggleStar);
  const isStarred = useImageStore((s) => s.isStarred);

  return (
    <button
      className={className}
      onClick={(e) => { e.stopPropagation(); toggleStar(id); }}
    >
      <Star size={12} fill={isStarred(id) ? 'currentColor' : 'none'} />
    </button>
  );
}
