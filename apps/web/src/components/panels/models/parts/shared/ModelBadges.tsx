import type { Modality, ModelStatus } from '@lofiaistudio/shared';
import { cn } from '@/lib/utils';
import { modelStatusLabel } from '../../modelPanelHelpers';

/** The modality letter shown in a model's tile. */
const LETTERS: Record<Modality, string> = { text: 'T', image: 'I', audio: 'A', video: 'V', '3d': '3' };

/** The gradient tile every list/card/row leads with. */
export function ModelIcon({
  modality,
  size = 32,
  className,
}: {
  modality: Modality;
  size?: number;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
      className={cn(
        'flex shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[var(--accent)] to-[var(--accent-2)] font-bold text-white',
        className,
      )}
    >
      {LETTERS[modality]}
    </div>
  );
}

const STATUS_TONE: Record<ModelStatus, string> = {
  loaded: 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]',
  loading: 'border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)]',
  error: 'border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] text-[var(--red)]',
  unloaded: 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-1)]',
};

const STATUS_DOT: Record<ModelStatus, string> = {
  loaded: 'bg-green-500',
  loading: 'bg-[var(--blue)]',
  error: 'bg-[var(--red)]',
  unloaded: 'bg-[var(--text-3)]',
};

/**
 * A model's load state, as a read-only indicator.
 *
 * It is deliberately *not* a switch: the load action lives in the details
 * drawer, because ComfyUI and the Qwen3 runtimes cannot honour one (they only
 * flip a flag in their own list) and Ollama's "load" is a download. A switch
 * that could not act on half the rows would announce an operable control that
 * does nothing.
 */
export function ModelStatusChip({ status, className }: { status: ModelStatus; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border px-2 py-0.5 text-[11px] font-semibold',
        STATUS_TONE[status],
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn('h-[6px] w-[6px] rounded-full', STATUS_DOT[status], status === 'loading' && 'animate-pulse')}
      />
      {modelStatusLabel(status)}
    </span>
  );
}

/** A model's modality, as a neutral pill. */
export function ModelModalityChip({ modality, className }: { modality: Modality; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-xl border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-1)]',
        className,
      )}
    >
      {modality}
    </span>
  );
}
