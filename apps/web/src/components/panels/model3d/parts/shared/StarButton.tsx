import { Star } from 'lucide-react';
import { useModel3DStore } from '@/stores/model3dStore';

interface StarButtonProps {
  id: string;
  className?: string;
  size?: number;
}

/** Star toggle for a generated 3D model. */
export function StarButton({
  id,
  className = 'relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors',
  size = 12,
}: StarButtonProps) {
  const toggleStar = useModel3DStore((s) => s.toggleStar);
  const isStarred = useModel3DStore((s) => s.isStarred);

  return (
    <button
      className={className}
      onClick={(e) => {
        e.stopPropagation();
        toggleStar(id);
      }}
    >
      <Star size={size} fill={isStarred(id) ? 'currentColor' : 'none'} />
    </button>
  );
}
