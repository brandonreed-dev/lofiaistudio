import { Star } from 'lucide-react';
import { useImageStore } from '@/stores/imageStore';

interface StarButtonProps {
  id: string;
  className?: string;
}

/** Star toggle for a generated image. */
export function StarButton({
  id,
  className = 'relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors',
}: StarButtonProps) {
  const toggleStar = useImageStore((s) => s.toggleStar);
  const isStarred = useImageStore((s) => s.isStarred);

  return (
    <button
      className={className}
      onClick={(e) => {
        e.stopPropagation();
        toggleStar(id);
      }}
    >
      <Star size={16} fill={isStarred(id) ? 'currentColor' : 'none'} />
    </button>
  );
}
