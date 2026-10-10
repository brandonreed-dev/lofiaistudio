import { Star } from 'lucide-react';
import { useAudioStore } from '@/stores/audioStore';

interface StarButtonProps {
  id: string;
  className?: string;
}

/** Star toggle for an audio result. */
export function StarButton({
  id,
  className = 'relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors',
}: StarButtonProps) {
  const toggleStar = useAudioStore((s) => s.toggleStar);
  const isStarred = useAudioStore((s) => s.isStarred);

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
