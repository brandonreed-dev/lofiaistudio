import { cn } from '@/lib/utils';
import { ACTIVITY_PRESETS } from '../activityCatalog';
import type { ActivityPreset } from '../types';

/**
 * Quick filters. A preset is applied through the same filter pipeline as the
 * facets, not stored as a second source of truth; `hasDuration` hides “Slow”
 * when no row carries a measurement, because it could only ever match nothing.
 */
export function ActivityPresets({
  preset,
  onSelect,
  hasDuration,
}: {
  preset: ActivityPreset;
  onSelect: (preset: ActivityPreset) => void;
  hasDuration: boolean;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-xs text-[var(--text-2)]">Views:</span>
      {ACTIVITY_PRESETS.filter((option) => option.value !== 'slow' || hasDuration).map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={preset === option.value}
          onClick={() => onSelect(option.value)}
          className={cn(
            'cursor-pointer rounded-full border px-3 py-1 text-xs transition-colors',
            preset === option.value
              ? 'border-[var(--accent)] bg-[var(--accent)]/10 font-semibold text-[var(--accent)]'
              : 'border-[var(--border-c)] bg-[var(--bg-1)] text-[var(--text-2)] hover:text-[var(--text-0)]',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
