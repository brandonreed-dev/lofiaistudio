import type { GeneratedImage } from '@/stores/imageStore';
import { useImageStore } from '@/stores/imageStore';

interface HistoryRowProps {
  image: GeneratedImage;
  selected: boolean;
  onSelect: (image: GeneratedImage) => void;
}

/** One history list row: thumbnail, prompt, params, tags, date. */
export function HistoryRow({ image, selected, onSelect }: HistoryRowProps) {
  const getTags = useImageStore((s) => s.getTags);

  return (
    <button
      type="button"
      className={
        selected
          ? 'flex w-full cursor-pointer items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 text-left transition-colors hover:bg-[var(--bg-2)] last:border-b-0 bg-[var(--bg-2)]'
          : 'flex w-full cursor-pointer items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 text-left transition-colors hover:bg-[var(--bg-2)] last:border-b-0'
      }
      onClick={() => onSelect(image)}
    >
      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md bg-[var(--bg-3)]">
        <img src={image.url} alt="" className="h-full w-full object-cover" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-[13px] font-semibold">
          {image.prompt.slice(0, 60)}
          {image.prompt.length > 60 ? '...' : ''}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
          {image.params.width}x{image.params.height} * Steps: {image.params.steps} * CFG: {image.params.cfgScale}
          {image.seed != null && ` * Seed: ${image.seed}`}
        </div>
        {getTags(image.id).length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {getTags(image.id).map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-1)]"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="shrink-0 whitespace-nowrap text-[11px] text-[var(--text-2)]">
        {new Date(image.timestamp).toLocaleDateString()}
      </div>
    </button>
  );
}
